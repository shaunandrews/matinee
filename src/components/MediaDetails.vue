<script setup lang="ts">
import type { PlexMediaItem, PlexMedia, PlexMediaPart } from '../plex'
import { formatDuration } from '../utils/media'
import Button from './Button.vue'

type SeasonGroup = {
  season: PlexMediaItem
  episodes: PlexMediaItem[]
}

defineProps<{
  item: PlexMediaItem
  thumb: string
  media?: PlexMedia
  part?: PlexMediaPart
  isPlayable: boolean
  isNowPlaying: boolean
  playbackMode: 'direct' | 'transcode'
  seasons: SeasonGroup[]
  isLoadingShow: boolean
}>()

const emit = defineEmits<{
  play: []
  selectItem: [item: PlexMediaItem]
}>()
</script>

<template>
  <article class="details">
    <div class="art">
      <img v-if="thumb" :src="thumb" :alt="`${item.title} poster`" />
    </div>

    <div class="details-copy">
      <p class="eyebrow">{{ item.type }}</p>
      <h2>{{ item.title }}</h2>
      <p class="meta">{{ [item.year, formatDuration(item.duration)].filter(Boolean).join(' / ') }}</p>

      <div v-if="isPlayable" class="details-actions">
        <Button type="button" :disabled="isNowPlaying" @click="emit('play')">
          {{ isNowPlaying ? 'Playing' : 'Play' }}
        </Button>
      </div>

      <p v-if="item.summary" class="summary">{{ item.summary }}</p>

      <div v-if="media" class="codec-strip">
        <span v-if="item.type !== 'show'">AUTO {{ playbackMode.toUpperCase() }}</span>
        <span v-if="media.container">{{ media.container.toUpperCase() }}</span>
        <span v-if="media.videoCodec">{{ media.videoCodec.toUpperCase() }}</span>
        <span v-if="media.audioCodec">{{ media.audioCodec.toUpperCase() }}</span>
        <span v-if="part?.size">{{ Math.round(Number(part.size) / 1024 / 1024) }} MB</span>
      </div>
    </div>

    <section v-if="item.type === 'show'" class="episode-browser">
      <p v-if="isLoadingShow" class="hint">Loading seasons and episodes...</p>

      <div v-for="group in seasons" v-else :key="group.season.ratingKey" class="season-group">
        <h3>{{ group.season.title }}</h3>
        <Button
          v-for="episode in group.episodes"
          :key="episode.ratingKey"
          type="button"
          @click="emit('selectItem', episode)"
        >
          <span>{{ episode.index ? `${episode.index}. ` : '' }}{{ episode.title }}</span>
          <small>{{ formatDuration(episode.duration) }}</small>
        </Button>
      </div>
    </section>
  </article>
</template>

<style scoped>
.details {
  display: grid;
  grid-template-columns: 7rem minmax(0, 1fr);
  gap: var(--space-l);
  align-items: start;
  min-width: 0;
}

.art {
  background-image: none !important;
}

.art img {
  width: 7rem;
  aspect-ratio: 2 / 3;
  object-fit: cover;
}

.details-copy,
.episode-browser,
.season-group {
  display: grid;
  gap: var(--space-m);
}

.details-copy {
  min-width: 0;
}

.eyebrow {
  margin-bottom: var(--space-xs);
  color: var(--color-muted);
  font-size: var(--font-size-xs);
  text-transform: uppercase;
}

h2 {
  font-size: var(--font-size-lg);
}

.meta,
.hint {
  color: var(--color-muted);
}

.details-actions {
  margin-bottom: var(--space-l);
}

.summary {
  max-width: 72ch;
  line-height: var(--line-height-readable);
}

.codec-strip {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-s);
}

.codec-strip span {
  border: 1px solid var(--color-border);
  padding: var(--space-xs) var(--space-s);
  color: var(--color-soft-text);
  font-size: var(--font-size-xs);
}

.episode-browser {
  grid-column: 1 / -1;
  margin-top: var(--space-s);
}

.season-group h3 {
  margin-bottom: 0;
}

.season-group :deep(.button) {
  display: flex;
  justify-content: space-between;
  gap: var(--space-m);
  width: 100%;
  text-align: left;
}

.season-group :deep(.button span) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.season-group :deep(.button small) {
  flex: 0 0 auto;
  color: var(--color-muted);
}

@media (max-width: 560px) {
  .details {
    grid-template-columns: 4.5rem minmax(0, 1fr);
  }

  .art img {
    width: 4.5rem;
  }

  .codec-strip span {
    font-size: var(--font-size-2xs);
  }
}
</style>
