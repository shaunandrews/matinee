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
import LibraryGrid from './LibraryGrid.vue'
import MediaDetails from './MediaDetails.vue'
import NowPlayingPanel from './NowPlayingPanel.vue'
import TopBar from './TopBar.vue'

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
  selectedItem: PlexMediaItem | null
  selectedThumb: string
  selectedMedia?: PlexMedia
  selectedPart?: PlexMediaPart
  selectedIsPlayable: boolean
  isSelectedNowPlaying: boolean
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
  selectItem: [item: PlexMediaItem]
  closeItem: []
  playItem: [item: PlexMediaItem]
  playerDragStart: [event: PointerEvent]
  playerResizeStart: [corner: 'nw' | 'ne' | 'sw' | 'se', event: PointerEvent]
  playerFullSizeToggle: []
  playerLog: [entry: Omit<PlexLogEntry, 'id' | 'timestamp'>]
  playerMediaSize: [size: { width: number; height: number }]
  playerProgress: [progress: { currentTime: number; duration: number; paused: boolean }]
  playNextUp: []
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

function openItem(item: PlexMediaItem, rect: CardRect) {
  modalOrigin.value = rect
  modalSourceRatingKey.value = item.ratingKey
  modalReady.value = false
  emit('selectItem', item)
}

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
        />
      </div>

      <LibraryGrid
        :connection="connection"
        :is-loading="isLoadingLibrary"
        :items="filteredItems"
        :active-rating-key="modalSourceRatingKey ?? undefined"
        @select-item="openItem"
      />
    </section>

    <Teleport to="body">
      <div
        v-if="selectedItem"
        class="modal-layer grid place-items-center p-xl"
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
          class="details-modal overflow-auto rounded-l p-xl"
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
            :playback-mode="selectedPlaybackMode"
            :seasons="selectedShowSeasons"
            :is-loading-show="isLoadingShow"
            @play="emit('playItem', selectedItem)"
            @play-item="emit('playItem', $event)"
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
  width: min(62rem, 100%);
  min-height: min(80svh, 48rem);
  max-height: min(48rem, calc(100svh - var(--space-xl) * 2));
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
  top: var(--space-m);
  right: var(--space-m);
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

  .modal-layer {
    padding: var(--space-m);
  }

  .details-modal {
    min-height: calc(100svh - var(--space-m) * 2);
    max-height: calc(100svh - var(--space-m) * 2);
    padding: var(--space-l);
  }
}
</style>
