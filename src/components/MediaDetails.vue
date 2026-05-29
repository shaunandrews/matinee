<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { PlexConnection, PlexMediaItem, PlexMedia, PlexMediaPart } from '../plex'
import { makePlexResourceUrl } from '../plex'
import { formatDuration } from '../utils/media'
import Button from './Button.vue'

type SeasonGroup = {
  season: PlexMediaItem
  episodes: PlexMediaItem[]
}

const props = defineProps<{
  item: PlexMediaItem
  thumb: string
  connection: PlexConnection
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
  playItem: [item: PlexMediaItem]
}>()

const selectedSeasonKey = ref('')
const selectedSeason = computed(() => {
  return props.seasons.find((group) => group.season.ratingKey === selectedSeasonKey.value) ?? props.seasons[0]
})

watch(
  () => props.item.ratingKey,
  () => {
    selectedSeasonKey.value = ''
  },
)

watch(
  () => props.seasons,
  (seasons) => {
    if (!seasons.length) {
      selectedSeasonKey.value = ''
      return
    }

    if (!seasons.some((group) => group.season.ratingKey === selectedSeasonKey.value)) {
      selectedSeasonKey.value = seasons[0].season.ratingKey
    }
  },
  { immediate: true },
)

function episodeThumb(episode: PlexMediaItem) {
  return makePlexResourceUrl(
    props.connection,
    episode.thumb || episode.art || props.item.thumb || props.item.art,
  )
}
</script>

<template>
  <article class="details grid gap-xl items-start min-w-0">
    <div class="art">
      <img v-if="thumb" class="w-full" :src="thumb" :alt="`${item.title} poster`" />
    </div>

    <div class="details-copy grid gap-m min-w-0 self-start rounded-s p-l">
      <div class="details-header hstack items-start gap-l justify-between min-w-0">
        <div class="title-block min-w-0">
          <p class="eyebrow mb-xs">{{ item.type }}</p>
          <h2>{{ item.title }}</h2>
          <p class="meta">{{ [item.year, formatDuration(item.duration)].filter(Boolean).join(' / ') }}</p>
        </div>

        <Button
          v-if="isPlayable"
          class="play-button flex-none px-s py-xs"
          type="button"
          :disabled="isNowPlaying"
          @click="emit('play')"
        >
          {{ isNowPlaying ? 'Playing' : 'Play' }}
        </Button>
      </div>

      <p v-if="item.summary" class="summary">{{ item.summary }}</p>
    </div>

    <section v-if="item.type === 'show'" class="episode-browser grid gap-l rounded-s mt-l p-l">
      <p v-if="isLoadingShow" class="hint">Loading seasons and episodes...</p>

      <template v-else-if="seasons.length">
        <nav class="season-nav hstack gap-s overflow-x-auto pb-xs" aria-label="Seasons">
          <Button
            v-for="group in seasons"
            :key="group.season.ratingKey"
            :aria-selected="group.season.ratingKey === selectedSeason?.season.ratingKey"
            :class="['flex-none whitespace-nowrap px-s py-xs', { active: group.season.ratingKey === selectedSeason?.season.ratingKey }]"
            role="tab"
            type="button"
            @click="selectedSeasonKey = group.season.ratingKey"
          >
            {{ group.season.title }}
          </Button>
        </nav>

        <div v-if="selectedSeason" class="season-group grid gap-m">
          <Button
            v-for="episode in selectedSeason.episodes"
            :key="episode.ratingKey"
            class="episode-row grid gap-m items-start w-full px-s py-xs text-left"
            type="button"
            @click="emit('playItem', episode)"
          >
            <img
              v-if="episodeThumb(episode)"
              class="w-full"
              :src="episodeThumb(episode)"
              :alt="`${episode.title} thumbnail`"
              loading="lazy"
            />
            <span v-else class="episode-thumb-fallback grid place-items-center">{{ episode.index || '' }}</span>

            <span class="episode-copy grid gap-xs min-w-0">
              <strong class="overflow-hidden whitespace-nowrap">{{ episode.index ? `${episode.index}. ` : '' }}{{ episode.title }}</strong>
              <small class="overflow-hidden whitespace-nowrap">{{ [episode.year, formatDuration(episode.duration)].filter(Boolean).join(' / ') }}</small>
              <span v-if="episode.summary" class="episode-summary overflow-hidden">{{ episode.summary }}</span>
            </span>
          </Button>
        </div>
      </template>

      <p v-else class="hint">No seasons were returned for this show.</p>
    </section>
  </article>
</template>

<style scoped>
.details {
  grid-template-columns: minmax(10rem, 14rem) minmax(0, 1fr);
}

.art {
  background-image: none !important;
}

.art img {
  aspect-ratio: 2 / 3;
  object-fit: cover;
}

.details-copy {
  border: 1px solid var(--color-chrome-border);
  background: color-mix(in srgb, var(--color-chrome-bg) 92%, transparent);
  box-shadow: 0 0.75rem 2rem rgb(0 0 0 / 20%);
  backdrop-filter: blur(14px);
}

.eyebrow {
  color: var(--color-chrome-fg-muted);
  font-size: var(--font-size-xs);
  text-transform: uppercase;
}

h2 {
  font-size: var(--font-size-lg);
}

.meta,
.hint {
  color: var(--color-chrome-fg-muted);
}

.summary {
  max-width: 72ch;
  line-height: var(--line-height-readable);
}

.episode-browser {
  grid-column: 1 / -1;
  border: 1px solid var(--color-chrome-border);
  background: color-mix(in srgb, var(--color-chrome-bg) 92%, transparent);
  box-shadow: 0 0.75rem 2rem rgb(0 0 0 / 20%);
  backdrop-filter: blur(14px);
}

.season-nav :deep(.button) {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg-muted);
}

.season-nav :deep(.button.active) {
  border-color: var(--color-chrome-fg);
  background: var(--color-chrome-fg);
  color: var(--color-chrome-bg);
}

.season-group :deep(.episode-row) {
  grid-template-columns: minmax(5.5rem, 9rem) minmax(0, 1fr);
  border: 1px solid var(--color-chrome-border);
  background: color-mix(in srgb, var(--color-chrome-bg) 82%, transparent);
}

.season-group :deep(.episode-row:hover),
.season-group :deep(.episode-row:focus-visible) {
  border-color: var(--color-chrome-fg);
}

.season-group :deep(.episode-row img),
.episode-thumb-fallback {
  aspect-ratio: 16 / 9;
  object-fit: cover;
  background: color-mix(in srgb, var(--color-chrome-fg) 8%, transparent);
}

.episode-thumb-fallback {
  color: var(--color-chrome-fg-muted);
  font-weight: 700;
}

.episode-copy strong,
.episode-copy small,
.episode-summary {
  text-overflow: ellipsis;
}

.episode-copy small,
.episode-summary {
  color: var(--color-chrome-fg-muted);
}

.episode-summary {
  display: -webkit-box;
  line-height: var(--line-height-readable);
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

@media (max-width: 560px) {
  .details {
    grid-template-columns: minmax(6rem, 8rem) minmax(0, 1fr);
    gap: var(--space-m);
  }

  .details-header {
    display: grid;
  }

  .season-group :deep(.episode-row) {
    grid-template-columns: 5rem minmax(0, 1fr);
  }
}
</style>
