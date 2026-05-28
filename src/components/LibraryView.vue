<script setup lang="ts">
import type { StyleValue } from 'vue'
import type {
  PlexConnection,
  PlexLibrarySection,
  PlexLogEntry,
  PlexMediaItem,
} from '../plex'
import LibrarySidebar from './LibrarySidebar.vue'
import NowPlayingPanel from './NowPlayingPanel.vue'
import TopBar from './TopBar.vue'

defineProps<{
  libraries: PlexLibrarySection[]
  selectedLibraryKey: string
  query: string
  mediaItems: PlexMediaItem[]
  filteredItems: PlexMediaItem[]
  selectedItem: PlexMediaItem | null
  selectedIsPlayable: boolean
  isSelectedNowPlaying: boolean
  isLoadingLibrary: boolean
  connection: PlexConnection
  nowPlayingItem: PlexMediaItem | null
  activePlayerSource: string
  nowPlayingPlaybackMode: 'direct' | 'transcode'
  nowPlayingPlaybackNote: string
  isEmbeddedBrowser: boolean
  externalBrowserUrl: string
  isPlayerFullSize: boolean
  playerStyle: StyleValue
}>()

const emit = defineEmits<{
  selectLibrary: [key: string]
  updateQuery: [query: string]
  selectItem: [item: PlexMediaItem]
  playItem: [item: PlexMediaItem]
  playerDragStart: [event: PointerEvent]
  playerResizeStart: [corner: 'nw' | 'ne' | 'sw' | 'se', event: PointerEvent]
  playerFullSizeToggle: []
  playerLog: [entry: Omit<PlexLogEntry, 'id' | 'timestamp'>]
  playerMediaSize: [size: { width: number; height: number }]
  stopPlayback: []
}>()
</script>

<template>
  <main class="shell" :class="{ 'has-player': nowPlayingItem }">
    <section class="content" aria-label="Library contents">
      <NowPlayingPanel
        v-if="nowPlayingItem"
        :source="activePlayerSource"
        :mode="nowPlayingPlaybackMode"
        :item-key="nowPlayingItem.ratingKey"
        :item-type="nowPlayingItem.type"
        :title="nowPlayingItem.title"
        :playback-note="nowPlayingPlaybackNote"
        :embedded-browser="isEmbeddedBrowser"
        :external-browser-url="externalBrowserUrl"
        :is-full-size="isPlayerFullSize"
        :style="playerStyle"
        @drag-start="emit('playerDragStart', $event)"
        @resize-start="emit('playerResizeStart', $event.corner, $event.event)"
        @full-size-toggle="emit('playerFullSizeToggle')"
        @log="emit('playerLog', $event)"
        @media-size="emit('playerMediaSize', $event)"
        @stop="emit('stopPlayback')"
      />

      <div class="browse-controls">
        <TopBar
          :libraries="libraries"
          :selected-library-key="selectedLibraryKey"
          @select-library="emit('selectLibrary', $event)"
        />

        <input
          :value="query"
          class="search"
          type="search"
          placeholder="Search loaded items"
          :disabled="!mediaItems.length"
          aria-label="Search loaded items"
          @input="emit('updateQuery', ($event.target as HTMLInputElement).value)"
        />
      </div>

      <LibrarySidebar
        :connection="connection"
        :is-loading="isLoadingLibrary"
        :items="filteredItems"
        :selected-rating-key="selectedItem?.ratingKey"
        :selected-is-playable="selectedIsPlayable"
        :is-selected-now-playing="isSelectedNowPlaying"
        @select-item="emit('selectItem', $event)"
        @play-item="emit('playItem', $event)"
      />
    </section>
  </main>
</template>

<style scoped>
.shell {
  min-height: 100svh;
}

.content {
  display: grid;
  gap: var(--space-2xl);
  min-width: 0;
  width: min(100%, 76rem);
  margin-inline: auto;
  padding: var(--space-xl) var(--space-l);
}

.browse-controls {
  display: grid;
  gap: var(--space-m);
  justify-items: center;
}

@media (max-width: 560px) {
  .content {
    padding: var(--space-m);
  }
}
</style>
