<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { StyleValue } from 'vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
  SliderRange,
  SliderRoot,
  SliderThumb,
  SliderTrack,
  ToggleGroupItem,
  ToggleGroupRoot,
  VisuallyHidden,
} from 'reka-ui'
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
// The cover art rides a CSS custom property so the backdrop and its pseudo
// layers (blur, scrim) can all read it without inline background juggling.
const modalCoverStyle = computed(() => ({
  '--cover-art': props.selectedThumb ? `url(${props.selectedThumb})` : 'none',
}))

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

function onGridSize(value?: number[]) {
  if (value?.length) {
    emit('updateGridSize', value[0])
  }
}

// A toggle group can emit undefined when the active item is clicked again;
// a browse mode must always stay selected, so ignore deselections.
function onBrowseModeChange(mode: unknown) {
  if (mode === 'all' || mode === 'collections') {
    emit('updateBrowseMode', mode)
  }
}

function onDialogOpenChange(open: boolean) {
  if (!open) {
    void closeModal()
  }
}

// The dialog would otherwise focus the Close button on open; keep the old
// behavior of focusing the panel itself (the ratingKey watcher handles it).
function onOpenAutoFocus(event: Event) {
  event.preventDefault()
}

// The floating player intentionally sits above the details modal (z-index 10 vs
// 9); interacting with it should not dismiss the dialog.
function onPointerDownOutside(event: CustomEvent<{ originalEvent: PointerEvent }>) {
  const target = event.detail?.originalEvent?.target ?? event.target

  if (target instanceof Element && target.closest('.now-playing')) {
    event.preventDefault()
  }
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

// Closing is a shared-element move: the poster flies back onto its (hidden)
// grid card while the glass cards and backdrop fade out. When the dialog
// unmounts, the real card reappears exactly where the poster landed.
async function animateModalOut() {
  const panel = modalPanel.value
  const origin = modalOrigin.value

  if (!panel || !origin || shouldReduceMotion()) {
    return
  }

  modalReady.value = false

  // If the open animation is still in flight (a fast close), drop it and snap
  // the panel to resting geometry so the measurements below are in viewport
  // space rather than inside a scaled panel.
  panel.getAnimations().forEach((animation) => animation.cancel())
  panel.style.transform = ''
  panel.style.opacity = ''
  panel.style.borderRadius = ''

  const poster = panel.querySelector<HTMLElement>('.details .art img')
  // Measure the source card's poster frame live — the stored origin rect covers
  // the whole card (caption included) and can drift if the layout changed.
  const frame = document.querySelector('.media-card-shell.modal-source .poster-frame')
  const animations: Animation[] = []

  for (const el of panel.querySelectorAll<HTMLElement>('.details-copy, .episode-browser, .modal-close')) {
    animations.push(el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }))
  }

  if (poster) {
    const from = poster.getBoundingClientRect()
    const to = frame?.getBoundingClientRect() ?? origin
    poster.style.transformOrigin = 'top left'

    animations.push(
      poster.animate(
        [
          { transform: 'translate(0, 0) scale(1, 1)' },
          {
            transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`,
          },
        ],
        { duration: 300, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'forwards' },
      ),
    )
  } else {
    animations.push(panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }))
  }

  await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)))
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

          <ToggleGroupRoot
            v-else
            type="single"
            class="scope-toggle hstack gap-2xs flex-none"
            aria-label="Browse mode"
            :model-value="browseMode"
            @update:model-value="onBrowseModeChange"
          >
            <ToggleGroupItem value="all" as-child>
              <Button class="scope-option px-s py-xs">All</Button>
            </ToggleGroupItem>
            <ToggleGroupItem value="collections" as-child>
              <Button class="scope-option px-s py-xs">Collections</Button>
            </ToggleGroupItem>
          </ToggleGroupRoot>

          <div class="control-cluster hstack items-center gap-l flex-none">
            <div class="size-control hstack items-center gap-xs flex-none">
              <Icon class="size-icon" name="grid-3x3-gap" />
              <SliderRoot
                class="size-slider"
                :model-value="[gridColumnMin]"
                :min="6"
                :max="14"
                :step="0.5"
                @update:model-value="onGridSize"
              >
                <SliderTrack class="size-slider-track">
                  <SliderRange class="size-slider-range" />
                </SliderTrack>
                <SliderThumb class="size-slider-thumb" aria-label="Grid item size" />
              </SliderRoot>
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

    <DialogRoot :open="Boolean(selectedItem)" @update:open="onDialogOpenChange">
      <DialogPortal>
        <DialogOverlay class="modal-backdrop" :class="{ ready: modalReady }" :style="modalCoverStyle" />

        <DialogContent
          v-if="selectedItem"
          as-child
          @open-auto-focus="onOpenAutoFocus"
          @pointer-down-outside="onPointerDownOutside"
        >
          <section
            ref="modalPanel"
            class="details-modal rounded-l"
            :class="{ ready: modalReady, closing: isClosing }"
            :aria-label="`${selectedItem.title} details`"
            tabindex="-1"
          >
            <VisuallyHidden>
              <DialogTitle>{{ selectedItem.title }} details</DialogTitle>
              <DialogDescription>Details and playback controls for {{ selectedItem.title }}</DialogDescription>
            </VisuallyHidden>

            <DialogClose class="modal-close grid place-items-center" aria-label="Close details">
              <Icon name="x-lg" />
            </DialogClose>

            <MediaDetails
              :item="selectedItem"
              :thumb="selectedThumb"
              :connection="connection"
              :media="selectedMedia"
              :part="selectedPart"
              :is-playable="selectedIsPlayable"
              :is-now-playing="isSelectedNowPlaying"
              :is-shuffling="isSelectedShuffling"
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
        </DialogContent>
      </DialogPortal>
    </DialogRoot>
  </main>
</template>

<style scoped>
.shell {
  min-height: 100svh;
}

/* Keep content clear of the notch/home bar when installed to the home screen. */
@media (max-width: 640px) {
  .content {
    padding-top: calc(var(--space-xl) + env(safe-area-inset-top));
    padding-bottom: calc(var(--space-2xl) + env(safe-area-inset-bottom));
    padding-left: calc(var(--space-l) + env(safe-area-inset-left));
    padding-right: calc(var(--space-l) + env(safe-area-inset-right));
  }
}

/* The backdrop carries the ambience: the cover art blown up, blurred, and
   slowly drifting behind a scrim, so the whole screen glows in the item's
   palette. It lives on the (non-scrolling) overlay so it holds still while
   the details panel scrolls. */
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 8;
  overflow: hidden;
  background: var(--color-chrome-bg);
  opacity: 0;
  transition: opacity 220ms ease-out;
}

/* Oversized and blurred; the negative inset keeps the blur's soft edges
   outside the viewport. */
.modal-backdrop::before {
  content: '';
  position: absolute;
  inset: -8%;
  background-image: var(--cover-art);
  background-position: center;
  background-size: cover;
  filter: blur(64px) saturate(1.5);
  animation: backdrop-drift 50s ease-in-out infinite alternate;
}

/* Scrim: light at the top so the art glows, heavier toward the bottom where
   the episode browser needs calm behind it. */
.modal-backdrop::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--color-chrome-bg) 25%, transparent),
    color-mix(in srgb, var(--color-chrome-bg) 75%, transparent)
  );
}

@keyframes backdrop-drift {
  from {
    transform: scale(1) translateY(-1%);
  }

  to {
    transform: scale(1.1) translateY(1%);
  }
}

.modal-backdrop.ready {
  opacity: 1;
}

.details-modal {
  position: fixed;
  inset: 0;
  /* Above the backdrop (8), below the floating player (10) so playback stays
     visible and interactive while browsing details. */
  z-index: 9;
  display: flex;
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
  /* The panel itself is clear glass over the backdrop art; the content cards
     inside carry their own frosted surfaces. */
  background: transparent;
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

.details-modal.ready {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .modal-backdrop {
    transition: none;
  }

  .modal-backdrop::before {
    animation: none;
  }
}

/* While closing, the panel must stay visible (dropping .ready would zero its
   opacity) so the poster can fly home; its children fade out individually. */
.details-modal.closing {
  pointer-events: none;
  opacity: 1;
}

.modal-close {
  position: absolute;
  top: max(var(--space-m), env(safe-area-inset-top));
  right: max(var(--space-m), env(safe-area-inset-right));
  z-index: 1;
  width: 2.5rem;
  height: 2.5rem;
  border: 1px solid var(--color-chrome-border);
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--color-chrome-bg) 80%, transparent);
  backdrop-filter: blur(14px);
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
  position: relative;
  display: flex;
  align-items: center;
  width: 7rem;
  height: 1.25rem;
  touch-action: none;
  user-select: none;
  cursor: pointer;
}

.size-slider-track {
  position: relative;
  flex: 1 1 auto;
  height: 3px;
  border-radius: var(--radius-full);
  background: var(--color-chrome-border);
}

.size-slider-range {
  position: absolute;
  height: 100%;
  border-radius: var(--radius-full);
  background: var(--color-chrome-fg);
}

.size-slider-thumb {
  display: block;
  width: 0.875rem;
  height: 0.875rem;
  border-radius: var(--radius-full);
  background: var(--color-chrome-fg);
}

.size-slider-thumb:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--color-chrome-fg) 40%, transparent);
  outline-offset: 2px;
}

/* Segmented All / Collections toggle, mirroring the season-nav pill styling. */
.scope-toggle :deep(.button) {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg-muted);
}

.scope-toggle :deep(.button[data-state='on']) {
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
