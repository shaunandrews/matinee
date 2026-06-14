<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { StyleValue } from 'vue'
import type {
  PlexConnection,
  PlexLibrarySection,
  PlexLogEntry,
  PlexMedia,
  PlexMediaItem,
  PlexMediaPart,
} from '../plex'
import Button from './Button.vue'
import ContinueWatchingRow from './ContinueWatchingRow.vue'
import Icon from './Icon.vue'
import LibraryGrid from './LibraryGrid.vue'
import MediaDetails from './MediaDetails.vue'
import NowPlayingPanel from './NowPlayingPanel.vue'
import TopBar from './TopBar.vue'
import DiskStatus from './DiskStatus.vue'
import { useBodyScrollLock } from '../composables/useBodyScrollLock'

type CardRect = {
  left: number
  top: number
  width: number
  height: number
}

type SeasonGroup = {
  season: PlexMediaItem
  episodes: PlexMediaItem[]
}

const props = defineProps<{
  libraries: PlexLibrarySection[]
  selectedLibraryKey: string
  query: string
  filteredItems: PlexMediaItem[]
  browseMode: 'all' | 'collections'
  activeCollection: PlexMediaItem | null
  sortOptions: { key: string; label: string }[]
  sortKey: string
  sortDir: 'asc' | 'desc'
  canToggleSortDir: boolean
  showSortControl: boolean
  gridColumnMin: number
  isSearching: boolean
  selectedItem: PlexMediaItem | null
  selectedThumb: string
  selectedMedia?: PlexMedia
  selectedPart?: PlexMediaPart
  selectedIsPlayable: boolean
  isSelectedNowPlaying: boolean
  isSelectedShuffling: boolean
  selectedPlaybackMode: 'direct' | 'transcode'
  selectedShowSeasons: SeasonGroup[]
  isLoadingLibrary: boolean
  isLoadingShow: boolean
  connection: PlexConnection
  nowPlayingItem: PlexMediaItem | null
  activePlayerSource: string
  nowPlayingPlaybackMode: 'direct' | 'transcode'
  nowPlayingPlaybackNote: string
  playRequestId: number
  startOffsetSeconds: number
  onDeckItems: PlexMediaItem[]
  nextUpItem: PlexMediaItem | null
  nextUpCountdown: number
  showNextUp: boolean
  isEmbeddedBrowser: boolean
  externalBrowserUrl: string
  isPlayerFullSize: boolean
  playerStyle: StyleValue
}>()

const emit = defineEmits<{
  selectLibrary: [key: string]
  updateQuery: [query: string]
  updateBrowseMode: [mode: 'all' | 'collections']
  openCollection: [collection: PlexMediaItem]
  closeCollection: []
  updateSort: [key: string]
  toggleSortDir: []
  updateGridSize: [value: number]
  selectItem: [item: PlexMediaItem]
  closeItem: []
  playItem: [item: PlexMediaItem, resume?: boolean]
  markWatched: [item: PlexMediaItem]
  markUnwatched: [item: PlexMediaItem]
  clearResume: [item: PlexMediaItem]
  deleteItem: [item: PlexMediaItem]
  shuffle: [item: PlexMediaItem]
  playerDragStart: [event: PointerEvent]
  playerResizeStart: [corner: 'nw' | 'ne' | 'sw' | 'se', event: PointerEvent]
  playerFullSizeToggle: []
  playerLog: [entry: Omit<PlexLogEntry, 'id' | 'timestamp'>]
  playerMediaSize: [size: { width: number; height: number }]
  playerProgress: [progress: { currentTime: number; duration: number; paused: boolean }]
  playNextUp: []
  restartStream: [reason: string]
  stopPlayback: []
}>()

const modalOrigin = ref<CardRect | null>(null)
const modalPanel = ref<HTMLElement | null>(null)
const modalSourceRatingKey = ref<string | null>(null)
const modalReady = ref(false)
const isClosing = ref(false)
const modalCoverStyle = computed(() => ({
  backgroundImage: props.selectedThumb
    ? `url(${props.selectedThumb})`
    : undefined,
}))

// The details modal is a full-viewport overlay, so lock the library behind it
// (every viewport) while it's open.
useBodyScrollLock(computed(() => Boolean(props.selectedItem)))

watch(
  () => props.selectedItem?.ratingKey,
  async (nextKey, previousKey) => {
    if (!nextKey || nextKey === previousKey) {
      return
    }

    isClosing.value = false
    await nextTick()
    modalPanel.value?.focus({ preventScroll: true })
    await animateModalIn()
  },
)

// The Continue Watching row only belongs on the default library browse — not in
// search results, the collections list, or a drilled-in collection.
const showContinueWatching = computed(
  () =>
    !props.isSearching &&
    !props.activeCollection &&
    props.browseMode === 'all' &&
    props.onDeckItems.length > 0,
)

// The main play button reports a Resume/Restart choice; episodes and On Deck
// items carry their own resume intent. All route through the single playItem emit.
function playMain(resume: boolean) {
  if (props.selectedItem) {
    emit('playItem', props.selectedItem, resume)
  }
}

function playChild(item: PlexMediaItem, resume?: boolean) {
  emit('playItem', item, resume)
}

function onGridSize(event: Event) {
  emit('updateGridSize', Number((event.target as HTMLInputElement).value))
}

function openItem(item: PlexMediaItem, rect: CardRect) {
  if (item.type === 'collection') {
    emit('openCollection', item)
    return
  }

  modalOrigin.value = rect
  modalSourceRatingKey.value = item.ratingKey
  modalReady.value = false
  emit('selectItem', item)
}

const collectionCountLabel = computed(() => {
  const collection = props.activeCollection

  if (!collection) {
    return ''
  }

  const count = Number(collection.childCount) || 0
  const noun = collection.subtype === 'show' ? 'show' : collection.subtype === 'artist' ? 'artist' : 'movie'

  return `${count} ${noun}${count === 1 ? '' : 's'}`
})

const gridEmptyLabel = computed(() => {
  if (props.isSearching) {
    return 'No items match this search.'
  }

  if (props.browseMode === 'collections' && !props.activeCollection) {
    return 'No collections in this library.'
  }

  return 'Nothing here yet.'
})

async function closeModal() {
  if (!props.selectedItem || isClosing.value) {
    return
  }

  isClosing.value = true
  await animateModalOut()
  isClosing.value = false
  emit('closeItem')
  modalSourceRatingKey.value = null
}

async function animateModalIn() {
  const panel = modalPanel.value
  const origin = modalOrigin.value

  if (!panel || !origin || shouldReduceMotion()) {
    modalReady.value = true
    return
  }

  const target = panel.getBoundingClientRect()
  const startTransform = getOriginTransform(origin, target)

  panel.style.borderRadius = '0px'
  panel.style.opacity = '0.98'
  panel.style.transform = startTransform

  await nextFrame()

  modalReady.value = true

  const panelAnimation = panel.animate(
    [
      {
        borderRadius: '0px',
        opacity: 0.98,
        transform: startTransform,
      },
      {
        borderRadius: '18px',
        opacity: 1,
        transform: 'translate(0, 0) scale(1, 1)',
      },
    ],
    {
      duration: 320,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    },
  )

  await panelAnimation.finished.catch(() => undefined)

  panel.style.borderRadius = ''
  panel.style.opacity = ''
  panel.style.transform = ''
}

async function animateModalOut() {
  const panel = modalPanel.value
  const origin = modalOrigin.value

  if (!panel || !origin || shouldReduceMotion()) {
    return
  }

  const target = panel.getBoundingClientRect()
  const endTransform = getOriginTransform(origin, target)
  modalReady.value = false

  await panel
    .animate(
      [
        {
          borderRadius: '18px',
          opacity: 1,
          transform: 'translate(0, 0) scale(1, 1)',
        },
        {
          borderRadius: '0px',
          opacity: 0,
          transform: endTransform,
        },
      ],
      {
        duration: 220,
        easing: 'cubic-bezier(0.4, 0, 1, 1)',
      },
    )
    .finished.catch(() => undefined)
}

function getOriginTransform(origin: CardRect, target: DOMRect) {
  const scaleX = origin.width / target.width
  const scaleY = origin.height / target.height

  return `translate(${origin.left - target.left}px, ${origin.top - target.top}px) scale(${scaleX}, ${scaleY})`
}

function nextFrame() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

function shouldReduceMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
</script>

<template>
  <main class="shell" :class="{ 'has-player': nowPlayingItem }">
    <section class="content grid gap-2xl min-w-0 w-full px-l py-xl" aria-label="Library contents">
      <NowPlayingPanel
        v-if="nowPlayingItem"
        :source="activePlayerSource"
        :mode="nowPlayingPlaybackMode"
        :item-key="nowPlayingItem.ratingKey"
        :item-type="nowPlayingItem.type"
        :title="nowPlayingItem.title"
        :playback-note="nowPlayingPlaybackNote"
        :play-request-id="playRequestId"
        :start-offset-seconds="startOffsetSeconds"
        :next-up-title="nextUpItem?.title ?? ''"
        :next-up-countdown="nextUpCountdown"
        :show-next-up="showNextUp"
        :embedded-browser="isEmbeddedBrowser"
        :external-browser-url="externalBrowserUrl"
        :is-full-size="isPlayerFullSize"
        :style="playerStyle"
        @drag-start="emit('playerDragStart', $event)"
        @resize-start="emit('playerResizeStart', $event.corner, $event.event)"
        @full-size-toggle="emit('playerFullSizeToggle')"
        @log="emit('playerLog', $event)"
        @media-size="emit('playerMediaSize', $event)"
        @progress="emit('playerProgress', $event)"
        @play-next-up="emit('playNextUp')"
        @restart-stream="emit('restartStream', $event)"
        @stop="emit('stopPlayback')"
      />

      <div class="browse-controls grid gap-m justify-items-center">
        <TopBar
          :libraries="libraries"
          :selected-library-key="selectedLibraryKey"
          :query="query"
          :is-search-disabled="!libraries.length"
          @select-library="emit('selectLibrary', $event)"
          @update-query="emit('updateQuery', $event)"
        >
          <template #end>
            <DiskStatus />
          </template>
        </TopBar>

        <div v-if="!isSearching" class="grid-controls hstack items-center gap-m flex-wrap justify-between w-full">
          <nav v-if="activeCollection" class="breadcrumb hstack items-center gap-s min-w-0" aria-label="Collection">
            <Button class="crumb-back hstack items-center gap-2xs flex-none px-s py-xs" type="button" @click="emit('closeCollection')">
              <Icon name="chevron-left" />
              Collections
            </Button>
            <span class="crumb-current overflow-hidden whitespace-nowrap min-w-0">
              <strong>{{ activeCollection.title }}</strong>
              <small v-if="collectionCountLabel"> · {{ collectionCountLabel }}</small>
            </span>
          </nav>

          <div v-else class="scope-toggle hstack gap-2xs flex-none" role="tablist" aria-label="Browse mode">
            <Button
              :class="['scope-option px-s py-xs', { active: browseMode === 'all' }]"
              :aria-selected="browseMode === 'all'"
              role="tab"
              type="button"
              @click="emit('updateBrowseMode', 'all')"
            >
              All
            </Button>
            <Button
              :class="['scope-option px-s py-xs', { active: browseMode === 'collections' }]"
              :aria-selected="browseMode === 'collections'"
              role="tab"
              type="button"
              @click="emit('updateBrowseMode', 'collections')"
            >
              Collections
            </Button>
          </div>

          <div class="control-cluster hstack items-center gap-l flex-none">
            <div class="size-control hstack items-center gap-xs flex-none">
              <Icon class="size-icon" name="grid-3x3-gap" />
              <input
                class="size-slider"
                type="range"
                min="6"
                max="14"
                step="0.5"
                :value="gridColumnMin"
                aria-label="Grid item size"
                @input="onGridSize"
              />
              <Icon class="size-icon size-icon-large" name="grid" />
            </div>

            <div v-if="showSortControl" class="sort-control hstack items-center gap-2xs flex-none">
              <label class="sort-label flex-none" for="sort-select">Sort</label>
              <select
                id="sort-select"
                class="sort-select rounded-s px-s py-xs"
                :value="sortKey"
                @change="emit('updateSort', ($event.target as HTMLSelectElement).value)"
              >
                <option v-for="option in sortOptions" :key="option.key" :value="option.key">
                  {{ option.label }}
                </option>
              </select>
              <Button
                class="sort-dir flex-none px-s py-xs"
                type="button"
                :disabled="!canToggleSortDir"
                :aria-label="sortDir === 'asc' ? 'Sort ascending' : 'Sort descending'"
                @click="emit('toggleSortDir')"
              >
                <Icon :name="sortDir === 'asc' ? 'sort-down-alt' : 'sort-down'" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      <ContinueWatchingRow
        v-if="showContinueWatching"
        :items="onDeckItems"
        :connection="connection"
        @resume="playChild($event, true)"
      />

      <LibraryGrid
        :connection="connection"
        :is-loading="isLoadingLibrary"
        :items="filteredItems"
        :active-rating-key="modalSourceRatingKey ?? undefined"
        :empty-label="gridEmptyLabel"
        :column-min="gridColumnMin"
        @select-item="openItem"
      />
    </section>

    <Teleport to="body">
      <div
        v-if="selectedItem"
        class="modal-layer grid place-items-center"
        :class="{ ready: modalReady, closing: isClosing }"
        @keydown.esc="closeModal"
      >
        <button
          class="modal-backdrop"
          type="button"
          aria-label="Close details"
          @click="closeModal"
        />

        <section
          ref="modalPanel"
          class="details-modal rounded-l"
          :class="{ closing: isClosing }"
          :style="modalCoverStyle"
          aria-modal="true"
          role="dialog"
          :aria-label="`${selectedItem.title} details`"
          tabindex="-1"
        >
          <button class="modal-close px-s py-xs" type="button" aria-label="Close details" @click="closeModal">
            Close
          </button>

          <MediaDetails
            :item="selectedItem"
            :thumb="selectedThumb"
            :connection="connection"
            :media="selectedMedia"
            :part="selectedPart"
            :is-playable="selectedIsPlayable"
            :is-now-playing="isSelectedNowPlaying"
            :is-shuffling="isSelectedShuffling"
            :playback-mode="selectedPlaybackMode"
            :seasons="selectedShowSeasons"
            :is-loading-show="isLoadingShow"
            @play="playMain"
            @play-item="playChild"
            @mark-watched="emit('markWatched', $event)"
            @mark-unwatched="emit('markUnwatched', $event)"
            @clear-resume="emit('clearResume', $event)"
            @delete-item="emit('deleteItem', $event)"
            @shuffle="emit('shuffle', selectedItem)"
          />
        </section>
      </div>
    </Teleport>
  </main>
</template>

<style scoped>
.shell {
  min-height: 100svh;
}

/* Keep content clear of the notch/home bar when installed to the home screen,
   and clear of the floating chat FAB at the bottom. */
@media (max-width: 640px) {
  .content {
    padding-top: calc(var(--space-xl) + env(safe-area-inset-top));
    padding-bottom: calc(var(--space-2xl) + env(safe-area-inset-bottom));
    padding-left: calc(var(--space-l) + env(safe-area-inset-left));
    padding-right: calc(var(--space-l) + env(safe-area-inset-right));
  }
}

.modal-layer {
  position: fixed;
  z-index: 8;
  inset: 0;
}

.modal-backdrop {
  position: absolute;
  inset: 0;
  border: 0;
  background: rgb(0 0 0 / 48%);
  cursor: pointer;
  opacity: 0;
  transition: opacity 220ms ease-out;
}

.modal-layer.ready .modal-backdrop {
  opacity: 1;
}

.details-modal {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  /* Vertical scroll only, and don't let over-scroll chain to the library behind. */
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  /* Pad with the larger of the design spacing or the device safe-area inset, so
     content and the Close button clear the notch/home bar in the installed PWA.
     env() is 0 on desktop, so this stays at --space-xl there. */
  padding: max(var(--space-xl), env(safe-area-inset-top))
    max(var(--space-xl), env(safe-area-inset-right))
    max(var(--space-xl), env(safe-area-inset-bottom))
    max(var(--space-xl), env(safe-area-inset-left));
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  background-position: top center;
  background-repeat: no-repeat;
  background-size: cover;
  box-shadow: 0 1.25rem 4rem rgb(0 0 0 / 24%);
  opacity: 0;
  transform-origin: top left;
  will-change: transform, opacity;
}

/* Constrain the content to a readable width and center it both axes within the
   full-viewport panel. margin:auto keeps the top reachable when content (e.g. a
   show's episode browser) is taller than the viewport and the panel scrolls. */
.details-modal :deep(.details) {
  width: min(62rem, 100%);
  margin: auto;
}

.modal-layer.ready .details-modal {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .modal-backdrop {
    transition: none;
  }
}

.details-modal.closing {
  pointer-events: none;
}

.modal-close {
  position: absolute;
  top: max(var(--space-m), env(safe-area-inset-top));
  right: max(var(--space-m), env(safe-area-inset-right));
  z-index: 1;
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg);
  cursor: pointer;
}

.modal-close:hover,
.modal-close:focus-visible {
  border-color: var(--color-chrome-fg);
}

@media (max-width: 560px) {
  .content {
    padding: var(--space-m);
  }

  .details-modal {
    padding: max(var(--space-l), env(safe-area-inset-top))
      max(var(--space-l), env(safe-area-inset-right))
      max(var(--space-l), env(safe-area-inset-bottom))
      max(var(--space-l), env(safe-area-inset-left));
  }
}

.size-control {
  color: var(--color-chrome-fg-muted);
}

.size-icon {
  font-size: var(--font-size-xs);
}

.size-icon-large {
  font-size: var(--font-size-md);
}

.size-slider {
  width: 7rem;
  accent-color: var(--color-chrome-fg);
  cursor: pointer;
}

/* Segmented All / Collections toggle, mirroring the season-nav pill styling. */
.scope-toggle :deep(.button) {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg-muted);
}

.scope-toggle :deep(.button.active) {
  border-color: var(--color-chrome-fg);
  background: var(--color-chrome-fg);
  color: var(--color-chrome-bg);
}

.sort-label {
  color: var(--color-chrome-fg-muted);
  font-size: var(--font-size-xs);
}

.sort-select {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg);
  font: inherit;
  cursor: pointer;
}

.sort-dir.button,
.crumb-back.button {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg);
}

.crumb-current {
  color: var(--color-chrome-fg-muted);
  text-overflow: ellipsis;
}

.crumb-current strong {
  color: var(--color-chrome-fg);
}
</style>
