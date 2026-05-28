<script setup lang="ts">
import type { PlexConnection, PlexMediaItem } from '../plex'
import { makePlexResourceUrl } from '../plex'
import { formatDuration } from '../utils/media'
import Button from './Button.vue'

defineProps<{
  items: PlexMediaItem[]
  selectedRatingKey?: string
  isSelectedNowPlaying: boolean
  selectedIsPlayable: boolean
  connection: PlexConnection
  isLoading: boolean
}>()

const emit = defineEmits<{
  selectItem: [item: PlexMediaItem]
  playItem: [item: PlexMediaItem]
}>()
</script>

<template>
  <section class="media-browser" :aria-busy="isLoading">
    <div v-if="isLoading" class="loading">Loading library...</div>

    <div v-else-if="items.length" class="media-grid">
      <article
        v-for="item in items"
        :key="item.ratingKey"
        class="media-card-shell"
      >
        <Button
          :class="{ selected: item.ratingKey === selectedRatingKey }"
          class="media-card"
          type="button"
          @click="emit('selectItem', item)"
        >
          <span class="poster-frame">
            <img
              v-if="item.thumb"
              :src="makePlexResourceUrl(connection, item.thumb)"
              :alt="`${item.title} poster`"
              loading="lazy"
            />
            <span v-else class="poster-fallback">{{ item.title.slice(0, 1) }}</span>
          </span>

          <span class="media-copy">
            <strong>{{ item.title }}</strong>
            <small>
              {{ [item.year, item.type === 'show' ? 'show' : formatDuration(item.duration)].filter(Boolean).join(' / ') }}
            </small>
          </span>
        </Button>

        <Button
          v-if="item.ratingKey === selectedRatingKey && selectedIsPlayable"
          class="play-button"
          type="button"
          :disabled="isSelectedNowPlaying"
          @click="emit('playItem', item)"
        >
          {{ isSelectedNowPlaying ? 'Playing' : 'Play' }}
        </Button>
      </article>
    </div>

    <div v-if="!isLoading && !items.length" class="loading">No items match this search.</div>
  </section>
</template>

<style scoped>
.loading {
  padding-block: var(--space-xl);
  color: var(--color-muted);
  text-align: center;
}

.media-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
  gap: var(--space-xl) var(--space-l);
  align-items: start;
}

.media-card-shell,
.media-card {
  display: grid;
  gap: var(--space-s);
  min-width: 0;
}

.media-card {
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
}

.media-card:hover .poster-frame,
.media-card:focus-visible .poster-frame {
  border-color: var(--color-text);
}

.media-card.selected .poster-frame {
  border-color: var(--color-text);
  box-shadow: 0 0 0 2px var(--color-text);
}

.poster-frame {
  display: block;
  overflow: hidden;
  width: 100%;
  aspect-ratio: 2 / 3;
  border: 1px solid var(--color-border);
  background: var(--color-selected);
}

.poster-frame img,
.poster-fallback {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.poster-fallback {
  display: grid;
  place-items: center;
  color: var(--color-muted);
  font-size: var(--font-size-xl);
  font-weight: 700;
}

.media-copy {
  display: grid;
  gap: var(--space-2xs);
  min-width: 0;
}

.media-copy small {
  color: var(--color-muted);
}

.media-copy strong,
.media-copy small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.media-card.selected .media-copy strong {
  font-weight: 800;
}

.play-button {
  justify-self: start;
  border: 1px solid var(--color-border);
  padding: var(--space-xs) var(--space-s);
  background: var(--color-surface);
  font-size: var(--font-size-sm);
  cursor: pointer;
}

.play-button:hover,
.play-button:focus-visible {
  border-color: var(--color-text);
}

@media (max-width: 560px) {
  .media-grid {
    grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
    gap: var(--space-l) var(--space-m);
  }
}
</style>
