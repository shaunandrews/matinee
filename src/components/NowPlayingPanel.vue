<script setup lang="ts">
import type { StyleValue } from 'vue'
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
}>()
</script>

<template>
  <section
    class="now-playing"
    :class="{ 'full-size': isFullSize }"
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
      :embedded-browser="embeddedBrowser"
      :external-browser-url="externalBrowserUrl"
      @drag-start="emit('dragStart', $event)"
      @log="emit('log', $event)"
      @media-size="emit('mediaSize', $event)"
    >
      <template #actions>
        <Button type="button" :aria-pressed="isFullSize" @click="emit('fullSizeToggle')">
          {{ isFullSize ? 'Float' : 'Full' }}
        </Button>
        <Button type="button" @click="emit('stop')">Stop</Button>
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
  display: grid;
  position: fixed;
  z-index: 10;
  right: var(--space-l);
  bottom: var(--space-l);
  width: min(34rem, calc(100vw - (var(--space-l) * 2)));
  aspect-ratio: 16 / 10;
  min-width: min(18rem, calc(100vw - var(--space-l)));
  min-height: 11rem;
  max-width: calc(100vw - var(--space-l));
  max-height: calc(100svh - var(--space-l));
  overflow: hidden;
  border-radius: 14px;
  background: var(--color-black);
  box-shadow: 0 0.75rem 2rem var(--color-panel-shadow);
}

.now-playing.full-size {
  max-width: 100vw;
  max-height: 100svh;
  border-radius: 0;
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

@media (max-width: 560px) {
  .now-playing {
    right: var(--space-s);
    bottom: var(--space-s);
    width: calc(100vw - (var(--space-s) * 2));
    min-width: min(16rem, calc(100vw - var(--space-s)));
    max-width: calc(100vw - var(--space-s));
    max-height: calc(100svh - var(--space-s));
  }
}
</style>
