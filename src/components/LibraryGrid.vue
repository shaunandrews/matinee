<script setup lang="ts">
import { computed } from 'vue'
import type { PlexConnection, PlexMediaItem } from '../plex'
import { makePlexResourceUrl } from '../plex'
import { formatDuration, isWatched, resumeFraction } from '../utils/media'
import Button from './Button.vue'
import Icon from './Icon.vue'

type CardRect = {
  left: number
  top: number
  width: number
  height: number
}

const props = withDefaults(
  defineProps<{
    items: PlexMediaItem[]
    activeRatingKey?: string
    connection: PlexConnection
    isLoading: boolean
    emptyLabel?: string
    columnMin?: number
  }>(),
  {
    emptyLabel: 'No items match this search.',
    columnMin: 8.5,
  },
)

// The grid's minimum column width (in rem) is slider-driven, so smaller values
// pack more, larger ones fewer-but-bigger posters.
const gridStyle = computed(() => ({ '--grid-min': `${props.columnMin}rem` }))

function collectionCount(item: PlexMediaItem) {
  const count = Number(item.childCount) || 0
  const noun = item.subtype === 'show' ? 'show' : item.subtype === 'artist' ? 'artist' : 'movie'

  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

const emit = defineEmits<{
  selectItem: [item: PlexMediaItem, rect: CardRect]
}>()

function selectItem(item: PlexMediaItem, event: MouseEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()

  emit('selectItem', item, {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  })
}
</script>

<template>
  <section class="library-grid-shell" :aria-busy="isLoading">
    <div v-if="isLoading" class="empty-state py-xl text-center">Loading library...</div>

    <div v-else-if="items.length" class="library-grid grid items-start" :style="gridStyle">
      <article
        v-for="item in items"
        :key="item.ratingKey"
        :class="{ 'modal-source': item.ratingKey === activeRatingKey }"
        class="media-card-shell grid gap-s min-w-0"
      >
        <Button
          class="media-card grid gap-s min-w-0 p-0 text-left"
          type="button"
          @click="selectItem(item, $event)"
        >
          <span class="poster-frame rounded-s block overflow-hidden w-full">
            <img
              v-if="item.thumb"
              class="w-full h-full"
              :src="makePlexResourceUrl(connection, item.thumb)"
              :alt="`${item.title} poster`"
              loading="lazy"
            />
            <span v-else class="poster-fallback grid place-items-center w-full h-full">{{ item.title.slice(0, 1) }}</span>

            <span v-if="isWatched(item)" class="watched-badge grid place-items-center" aria-label="Watched">
              <Icon name="check-lg" />
            </span>

            <span v-if="resumeFraction(item) > 0" class="resume-bar" aria-hidden="true">
              <span class="resume-fill block h-full" :style="{ width: `${resumeFraction(item) * 100}%` }" />
            </span>
          </span>

          <span class="media-copy grid gap-2xs min-w-0">
            <strong>{{ item.title }}</strong>
            <small v-if="item.type === 'collection'">{{ collectionCount(item) }}</small>
            <small v-else>
              {{
                [item.year, item.type === 'show' ? 'show' : formatDuration(item.duration)]
                  .filter(Boolean)
                  .join(' / ')
              }}
            </small>
          </span>
        </Button>
      </article>
    </div>

    <div v-else class="empty-state py-xl text-center">{{ emptyLabel }}</div>
  </section>
</template>

<style scoped>
.empty-state {
  color: var(--color-chrome-fg-muted);
}

.library-grid {
  grid-template-columns: repeat(auto-fill, minmax(var(--grid-min, 8.5rem), 1fr));
  gap: var(--space-xl) var(--space-l);
}

.media-card-shell.modal-source {
  visibility: hidden;
}

.media-card {
  padding: 0;
  border: 0;
  background: transparent;
}

.media-card:hover,
.media-card:focus-visible {
  background: transparent;
}

.media-card:hover .poster-frame,
.media-card:focus-visible .poster-frame {
  border-color: var(--color-chrome-fg);
}

.poster-frame {
  position: relative;
  aspect-ratio: 2 / 3;
  border: 1px solid var(--color-chrome-border);
  background: color-mix(in srgb, var(--color-chrome-fg) 8%, transparent);
}

.watched-badge {
  position: absolute;
  top: var(--space-xs);
  right: var(--space-xs);
  width: 1.5rem;
  height: 1.5rem;
  border-radius: var(--radius-full);
  background: var(--color-chrome-fg);
  color: var(--color-chrome-bg);
  font-size: var(--font-size-xs);
  box-shadow: 0 0.125rem 0.5rem rgb(0 0 0 / 35%);
}

.resume-bar {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 0.375rem;
  background: var(--color-progress-track);
}

.resume-fill {
  background: var(--color-progress);
}

.poster-frame img,
.poster-fallback {
  object-fit: cover;
}

.poster-fallback {
  color: var(--color-chrome-fg-muted);
  font-size: var(--font-size-xl);
  font-weight: 700;
}

.media-copy small {
  color: var(--color-chrome-fg-muted);
}

.media-copy strong,
.media-copy small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 560px) {
  .library-grid {
    grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
    gap: var(--space-l) var(--space-m);
  }
}
</style>
