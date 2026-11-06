<script setup lang="ts">
import type { StyleValue } from 'vue'
import { Toggle } from 'reka-ui'
import type { PlexLogEntry } from '../plex'
import Button from './Button.vue'
import PlexPlayer from './PlexPlayer.vue'

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se'

const resizeCorners: ResizeCorner[] = ['nw', 'ne', 'sw', 'se']

defineProps<{
  source: string
  mode: 'direct' | 'transcode'
  itemKey: string
  itemType: string
  title: string
  playbackNote: string
  playRequestId: number
  startOffsetSeconds: number
  nextUpTitle: string
  nextUpCountdown: number
  showNextUp: boolean
  embeddedBrowser: boolean
  externalBrowserUrl: string
  isFullSize: boolean
  style?: StyleValue
}>()

const emit = defineEmits<{
  dragStart: [event: PointerEvent]
  resizeStart: [payload: { corner: ResizeCorner; event: PointerEvent }]
  fullSizeToggle: []
  stop: []
  log: [entry: Omit<PlexLogEntry, 'id' | 'timestamp'>]
  mediaSize: [size: { width: number; height: number }]
  progress: [progress: { currentTime: number; duration: number; paused: boolean }]
  playNextUp: []
  restartStream: [reason: string]
}>()
</script>

<template>
  <section
    class="now-playing grid overflow-hidden rounded-m"
    :class="{ 'full-size': isFullSize, 'rounded-0': isFullSize }"
    :style="style"
    aria-label="Now playing"
  >
    <PlexPlayer
      :source="source"
      :mode="mode"
      :item-key="itemKey"
      :item-type="itemType"
      :title="title"
      :playback-note="playbackNote"
      :play-request-id="playRequestId"
      :start-offset-seconds="startOffsetSeconds"
      :next-up-title="nextUpTitle"
      :next-up-countdown="nextUpCountdown"
      :show-next-up="showNextUp"
      :embedded-browser="embeddedBrowser"
      :external-browser-url="externalBrowserUrl"
      @drag-start="emit('dragStart', $event)"
      @log="emit('log', $event)"
      @media-size="emit('mediaSize', $event)"
      @progress="emit('progress', $event)"
      @play-next-up="emit('playNextUp')"
      @restart-stream="emit('restartStream', $event)"
    >
      <template #actions>
        <Toggle :model-value="isFullSize" as-child @update:model-value="emit('fullSizeToggle')">
          <Button class="px-s py-xs" type="button">
            {{ isFullSize ? 'Float' : 'Full' }}
          </Button>
        </Toggle>
        <Button class="px-s py-xs" type="button" @click="emit('stop')">Stop</Button>
      </template>
    </PlexPlayer>

    <template v-if="!isFullSize">
      <span
        v-for="corner in resizeCorners"
        :key="corner"
        :class="['resize-handle', `resize-${corner}`]"
        aria-hidden="true"
        @pointerdown="emit('resizeStart', { corner, event: $event })"
      />
    </template>
  </section>
</template>

<style scoped>
.now-playing {
  position: fixed;
  z-index: 10;
  /* The details modal (Reka Dialog) sets pointer-events: none on the body while
     open; the player floats above that modal by design, so re-enable it. */
  pointer-events: auto;
  right: var(--space-l);
  bottom: var(--space-l);
  width: min(34rem, calc(100vw - (var(--space-l) * 2)));
  aspect-ratio: 16 / 10;
  min-width: min(18rem, calc(100vw - var(--space-l)));
  min-height: 11rem;
  max-width: calc(100vw - var(--space-l));
  max-height: calc(100svh - var(--space-l));
  overflow: hidden;
  background: #000;
  box-shadow: 0 0.75rem 2rem rgb(0 0 0 / 24%);
}

.now-playing.full-size {
  max-width: 100vw;
  max-height: 100svh;
}

.now-playing :deep(.player) {
  max-height: none;
}

.resize-handle {
  position: absolute;
  z-index: 2;
  width: 18px;
  height: 18px;
  touch-action: none;
}

.resize-nw {
  top: 0;
  left: 0;
  cursor: nwse-resize;
}

.resize-ne {
  top: 0;
  right: 0;
  cursor: nesw-resize;
}

.resize-sw {
  bottom: 0;
  left: 0;
  cursor: nesw-resize;
}

.resize-se {
  right: 0;
  bottom: 0;
  cursor: nwse-resize;
}

/* Playback isn't a mobile target, but if the player ever opens on a phone,
   dock it full-width at the bottom instead of floating. !important defeats any
   stale drag/resize position carried in the inline style. */
@media (max-width: 640px) {
  .now-playing {
    inset: auto 0 0 0 !important;
    width: 100vw !important;
    min-width: 0 !important;
    max-width: 100vw !important;
    height: auto !important;
    max-height: 70svh !important;
    border-radius: 0 !important;
  }

  .resize-handle {
    display: none;
  }
}
</style>
