<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { PlexConnection, PlexMediaItem, PlexMedia, PlexMediaPart } from '../plex'
import { makePlexResourceUrl } from '../plex'
import { formatDuration, formatTimecode, isWatched, resumeFraction } from '../utils/media'
import Button from './Button.vue'
import Icon from './Icon.vue'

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
  isShuffling: boolean
  playbackMode: 'direct' | 'transcode'
  seasons: SeasonGroup[]
  isLoadingShow: boolean
}>()

const emit = defineEmits<{
  play: [resume: boolean]
  playItem: [item: PlexMediaItem, resume?: boolean]
  shuffle: []
  markWatched: [item: PlexMediaItem]
  markUnwatched: [item: PlexMediaItem]
  clearResume: [item: PlexMediaItem]
  deleteItem: [item: PlexMediaItem]
}>()

// Below this much progress, "Resume" isn't worth offering — just play from start.
const RESUME_PROMPT_THRESHOLD_MS = 60_000

const itemWatched = computed(() => isWatched(props.item))
const resumeOffsetMs = computed(() => Number(props.item.viewOffset) || 0)
const canResume = computed(
  () => props.isPlayable && !itemWatched.value && resumeOffsetMs.value > RESUME_PROMPT_THRESHOLD_MS,
)
const resumeLabel = computed(() => `Resume ${formatTimecode(resumeOffsetMs.value)}`)

function episodeWatched(episode: PlexMediaItem) {
  return isWatched(episode)
}

function episodeResumeFraction(episode: PlexMediaItem) {
  return resumeFraction(episode)
}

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

        <div v-if="isPlayable" class="play-actions hstack items-center gap-xs flex-none">
          <template v-if="canResume && !isNowPlaying">
            <Button class="play-button px-s py-xs" type="button" @click="emit('play', true)">
              {{ resumeLabel }}
            </Button>
            <Button class="secondary-action px-s py-xs" type="button" @click="emit('play', false)">
              Start over
            </Button>
          </template>
          <Button
            v-else
            class="play-button px-s py-xs"
            type="button"
            :disabled="isNowPlaying"
            @click="emit('play', false)"
          >
            {{ isNowPlaying ? 'Playing' : 'Play' }}
          </Button>
        </div>

        <Button
          v-else-if="item.type === 'show'"
          :class="['play-button hstack items-center gap-xs flex-none px-s py-xs', { active: isShuffling }]"
          type="button"
          :aria-pressed="isShuffling"
          @click="emit('shuffle')"
        >
          <Icon name="shuffle" />
          {{ isShuffling ? 'Shuffling' : 'Shuffle' }}
        </Button>
      </div>

      <p v-if="item.summary" class="summary">{{ item.summary }}</p>

      <div class="watch-controls hstack items-center gap-xs flex-wrap">
        <Button
          v-if="itemWatched"
          class="watch-control hstack items-center gap-2xs px-s py-xs"
          type="button"
          @click="emit('markUnwatched', item)"
        >
          <Icon name="eye-slash" />
          Mark unwatched
        </Button>
        <Button
          v-else
          class="watch-control hstack items-center gap-2xs px-s py-xs"
          type="button"
          @click="emit('markWatched', item)"
        >
          <Icon name="check-lg" />
          Mark watched
        </Button>

        <Button
          v-if="resumeOffsetMs > 0 && !itemWatched"
          class="watch-control hstack items-center gap-2xs px-s py-xs"
          type="button"
          @click="emit('clearResume', item)"
        >
          <Icon name="x-circle" />
          Clear resume
        </Button>

        <Button
          class="watch-control delete-control hstack items-center gap-2xs px-s py-xs"
          type="button"
          @click="emit('deleteItem', item)"
        >
          <Icon name="trash" />
          Delete
        </Button>
      </div>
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

        <div v-if="selectedSeason" class="season-toolbar hstack items-center justify-between gap-m flex-wrap">
          <span class="season-meta">{{ selectedSeason.episodes.length }} episodes</span>
          <Button
            class="delete-control hstack items-center gap-2xs px-s py-xs"
            type="button"
            @click="emit('deleteItem', selectedSeason.season)"
          >
            <Icon name="trash" />
            Delete season
          </Button>
        </div>

        <div v-if="selectedSeason" class="season-group grid gap-m">
          <div v-for="episode in selectedSeason.episodes" :key="episode.ratingKey" class="episode-cell">
            <Button
              class="episode-row grid gap-m items-start w-full px-s py-xs text-left"
              type="button"
              @click="emit('playItem', episode)"
            >
            <span class="episode-thumb-wrap block w-full">
              <img
                v-if="episodeThumb(episode)"
                class="w-full block"
                :src="episodeThumb(episode)"
                :alt="`${episode.title} thumbnail`"
                loading="lazy"
              />
              <span v-else class="episode-thumb-fallback grid place-items-center">{{ episode.index || '' }}</span>

              <span v-if="episodeWatched(episode)" class="episode-watched grid place-items-center" aria-label="Watched">
                <Icon name="check-lg" />
              </span>

              <span v-if="episodeResumeFraction(episode) > 0" class="episode-resume-bar" aria-hidden="true">
                <span class="episode-resume-fill block h-full" :style="{ width: `${episodeResumeFraction(episode) * 100}%` }" />
              </span>
            </span>

            <span class="episode-copy grid gap-xs min-w-0">
              <strong class="overflow-hidden whitespace-nowrap">{{ episode.index ? `${episode.index}. ` : '' }}{{ episode.title }}</strong>
              <small class="overflow-hidden whitespace-nowrap">{{ [episode.year, formatDuration(episode.duration)].filter(Boolean).join(' / ') }}</small>
              <span v-if="episode.summary" class="episode-summary overflow-hidden">{{ episode.summary }}</span>
            </span>
            </Button>

            <button
              class="episode-delete grid place-items-center"
              type="button"
              :aria-label="`Delete ${episode.title}`"
              @click.stop="emit('deleteItem', episode)"
            >
              <Icon name="trash" />
            </button>
          </div>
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

/* Contain horizontal over-scroll so swiping the season pills past the end doesn't
   trigger the browser's back gesture or chain to the page. */
.season-nav {
  overscroll-behavior-x: contain;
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

.episode-thumb-wrap {
  position: relative;
}

.episode-watched {
  position: absolute;
  top: var(--space-2xs);
  right: var(--space-2xs);
  width: 1.25rem;
  height: 1.25rem;
  border-radius: var(--radius-full);
  background: var(--color-chrome-fg);
  color: var(--color-chrome-bg);
  font-size: var(--font-size-2xs);
}

.episode-resume-bar {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 0.375rem;
  background: var(--color-progress-track);
}

.episode-resume-fill {
  background: var(--color-progress);
}

.watch-controls :deep(.button) {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg-muted);
  font-size: var(--font-size-xs);
}

.watch-controls :deep(.button:hover),
.watch-controls :deep(.button:focus-visible) {
  border-color: var(--color-chrome-fg);
  color: var(--color-chrome-fg);
}

/* Destructive controls read in red, and recolor their border on hover/focus
   rather than the neutral chrome color. */
.delete-control.button,
.watch-controls :deep(.delete-control.button) {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: #e5484d;
}

.delete-control.button:hover,
.delete-control.button:focus-visible,
.watch-controls :deep(.delete-control.button:hover),
.watch-controls :deep(.delete-control.button:focus-visible) {
  border-color: #e5484d;
  color: #e5484d;
}

.season-toolbar {
  color: var(--color-chrome-fg-muted);
  font-size: var(--font-size-xs);
}

.season-toolbar :deep(.delete-control.button) {
  font-size: var(--font-size-xs);
}

.episode-cell {
  position: relative;
}

/* A trash overlay that stays out of the way until you hover or focus the
   episode (or tab to the button itself). */
.episode-delete {
  position: absolute;
  top: var(--space-xs);
  right: var(--space-xs);
  width: 1.75rem;
  height: 1.75rem;
  border: 1px solid var(--color-chrome-border);
  border-radius: var(--radius-full);
  background: var(--color-chrome-bg);
  color: #e5484d;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.12s ease;
}

.episode-cell:hover .episode-delete,
.episode-cell:focus-within .episode-delete,
.episode-delete:focus-visible {
  opacity: 1;
}

.episode-delete:hover,
.episode-delete:focus-visible {
  border-color: #e5484d;
  background: color-mix(in srgb, #e5484d 12%, var(--color-chrome-bg));
}

.secondary-action.button {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg);
}

.secondary-action.button:hover,
.secondary-action.button:focus-visible {
  border-color: var(--color-chrome-fg);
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
