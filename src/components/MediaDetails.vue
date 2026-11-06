<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Toggle,
  ToggleGroupItem,
  ToggleGroupRoot,
} from 'reka-ui'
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

// Passive state next to the meta line, so watched-ness doesn't have to be
// inferred from which actions are offered.
const remainingLabel = computed(() => {
  if (resumeFraction(props.item) <= 0) {
    return ''
  }

  const remainingMs = Math.max(Number(props.item.duration) - resumeOffsetMs.value, 60_000)

  return `${formatDuration(String(remainingMs))} left`
})

const showProgressLabel = computed(() => {
  if (props.item.type !== 'show') {
    return ''
  }

  const leaf = Number(props.item.leafCount) || 0
  const viewed = Number(props.item.viewedLeafCount) || 0

  if (!leaf || !viewed || viewed >= leaf) {
    return ''
  }

  return `${viewed} of ${leaf} watched`
})

// The show's "up next" episode: an in-progress episode wins, then the first
// unwatched one. A fully-watched show starts again from the beginning.
const nextEpisode = computed(() => {
  const episodes = props.seasons.flatMap((group) => group.episodes)

  if (!episodes.length) {
    return undefined
  }

  return (
    episodes.find((episode) => !isWatched(episode) && (Number(episode.viewOffset) || 0) > 0) ??
    episodes.find((episode) => !isWatched(episode)) ??
    episodes[0]
  )
})

const nextEpisodeResumes = computed(() => {
  const episode = nextEpisode.value

  return Boolean(episode && !isWatched(episode) && (Number(episode.viewOffset) || 0) > 0)
})

const nextEpisodeLabel = computed(() => {
  const episode = nextEpisode.value

  if (!episode) {
    return ''
  }

  const code = [
    episode.parentIndex ? `S${episode.parentIndex}` : '',
    episode.index ? `E${episode.index}` : '',
  ]
    .filter(Boolean)
    .join(' ')
  const verb = nextEpisodeResumes.value ? 'Resume' : 'Play'

  return code ? `${verb} ${code}` : verb
})

function playNextEpisode() {
  if (nextEpisode.value) {
    emit('playItem', nextEpisode.value, nextEpisodeResumes.value)
  }
}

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

// A toggle group can emit undefined when the active item is clicked again;
// a season must always stay selected, so ignore deselections.
function onSeasonChange(key: unknown) {
  if (typeof key === 'string' && key) {
    selectedSeasonKey.value = key
  }
}

function episodeThumb(episode: PlexMediaItem) {
  return makePlexResourceUrl(
    props.connection,
    episode.thumb || episode.art || props.item.thumb || props.item.art,
  )
}
</script>

<template>
  <article class="details grid gap-xl items-start min-w-0">
    <div class="art" :style="thumb ? { '--cover-art': `url(${thumb})` } : undefined">
      <img v-if="thumb" class="w-full rounded-s" :src="thumb" :alt="`${item.title} poster`" />
    </div>

    <div class="details-copy grid gap-m min-w-0 self-start rounded-s p-l">
      <div class="title-block min-w-0">
        <p class="eyebrow mb-xs">{{ item.type }}</p>
        <h2>{{ item.title }}</h2>
        <p class="meta hstack items-center gap-s flex-wrap">
          {{ [item.year, formatDuration(item.duration)].filter(Boolean).join(' / ') }}

          <span v-if="itemWatched" class="status-pill hstack items-center gap-2xs">
            <Icon name="check-lg" />
            Watched
          </span>
          <span v-else-if="remainingLabel" class="status-pill in-progress hstack items-center gap-2xs">
            {{ remainingLabel }}
          </span>
          <span v-else-if="showProgressLabel" class="status-pill hstack items-center gap-2xs">
            {{ showProgressLabel }}
          </span>
        </p>
      </div>

      <div class="action-bar hstack items-center gap-xs flex-wrap">
        <template v-if="isPlayable">
          <template v-if="canResume && !isNowPlaying">
            <Button class="play-button hstack items-center gap-xs" type="button" @click="emit('play', true)">
              <Icon name="play-fill" />
              {{ resumeLabel }}
            </Button>
            <Button
              class="secondary-action hstack items-center gap-2xs px-s py-xs"
              type="button"
              @click="emit('play', false)"
            >
              <Icon name="arrow-counterclockwise" />
              Start over
            </Button>
          </template>
          <Button
            v-else
            class="play-button hstack items-center gap-xs"
            type="button"
            :disabled="isNowPlaying"
            @click="emit('play', false)"
          >
            <Icon name="play-fill" />
            {{ isNowPlaying ? 'Playing' : 'Play' }}
          </Button>
        </template>

        <template v-else-if="item.type === 'show'">
          <Button
            v-if="nextEpisode"
            class="play-button hstack items-center gap-xs"
            type="button"
            @click="playNextEpisode"
          >
            <Icon name="play-fill" />
            {{ nextEpisodeLabel }}
          </Button>

          <Toggle :model-value="isShuffling" as-child @update:model-value="emit('shuffle')">
            <Button
              :class="['secondary-action hstack items-center gap-2xs px-s py-xs', { active: isShuffling }]"
              type="button"
              :aria-label="isShuffling ? 'Stop shuffling' : 'Shuffle'"
            >
              <Icon name="shuffle" />
              <template v-if="!nextEpisode">{{ isShuffling ? 'Shuffling' : 'Shuffle' }}</template>
            </Button>
          </Toggle>
        </template>

        <DropdownMenuRoot>
          <DropdownMenuTrigger as-child>
            <Button class="secondary-action px-s py-xs" type="button" aria-label="More actions">
              <Icon name="three-dots" />
            </Button>
          </DropdownMenuTrigger>

          <DropdownMenuContent class="menu-content rounded-s" align="start" :side-offset="6">
            <DropdownMenuItem
              v-if="itemWatched"
              class="menu-item hstack items-center gap-2xs rounded-s"
              @select="emit('markUnwatched', item)"
            >
              <Icon name="eye-slash" />
              Mark unwatched
            </DropdownMenuItem>
            <DropdownMenuItem
              v-else
              class="menu-item hstack items-center gap-2xs rounded-s"
              @select="emit('markWatched', item)"
            >
              <Icon name="check-lg" />
              Mark watched
            </DropdownMenuItem>

            <DropdownMenuItem
              v-if="resumeOffsetMs > 0 && !itemWatched"
              class="menu-item hstack items-center gap-2xs rounded-s"
              @select="emit('clearResume', item)"
            >
              <Icon name="x-circle" />
              Clear progress
            </DropdownMenuItem>

            <DropdownMenuSeparator class="menu-separator" />

            <DropdownMenuItem
              class="menu-item danger hstack items-center gap-2xs rounded-s"
              @select="emit('deleteItem', item)"
            >
              <Icon name="trash" />
              Delete&hellip;
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenuRoot>
      </div>

      <p v-if="item.summary" class="summary">{{ item.summary }}</p>
    </div>

    <section v-if="item.type === 'show'" class="episode-browser grid gap-l rounded-s mt-l p-l">
      <p v-if="isLoadingShow" class="hint">Loading seasons and episodes...</p>

      <template v-else-if="seasons.length">
        <ToggleGroupRoot
          as="nav"
          type="single"
          class="season-nav hstack gap-s overflow-x-auto pb-xs"
          aria-label="Seasons"
          :model-value="selectedSeason?.season.ratingKey"
          @update:model-value="onSeasonChange"
        >
          <ToggleGroupItem
            v-for="group in seasons"
            :key="group.season.ratingKey"
            :value="group.season.ratingKey"
            as-child
          >
            <Button class="flex-none whitespace-nowrap px-s py-xs">
              {{ group.season.title }}
            </Button>
          </ToggleGroupItem>
        </ToggleGroupRoot>

        <div v-if="selectedSeason" class="season-toolbar hstack items-center justify-between gap-m flex-wrap">
          <span class="season-meta">{{ selectedSeason.episodes.length }} episodes</span>

          <DropdownMenuRoot>
            <DropdownMenuTrigger as-child>
              <Button
                class="secondary-action px-s py-xs"
                type="button"
                :aria-label="`${selectedSeason.season.title} actions`"
              >
                <Icon name="three-dots" />
              </Button>
            </DropdownMenuTrigger>

            <DropdownMenuContent class="menu-content rounded-s" align="end" :side-offset="6">
              <DropdownMenuItem
                class="menu-item danger hstack items-center gap-2xs rounded-s"
                @select="emit('deleteItem', selectedSeason.season)"
              >
                <Icon name="trash" />
                Delete season&hellip;
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuRoot>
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
  position: relative;
  background-image: none !important;
}

/* An ambient glow cast by the poster itself: the same art, blurred and let
   bleed past the edges, sitting behind the lifted print. */
.art::before {
  content: '';
  position: absolute;
  inset: 6% -6% -4%;
  background-image: var(--cover-art);
  background-position: center;
  background-size: cover;
  filter: blur(28px) saturate(1.4);
  opacity: 0.6;
  transition: opacity 0.15s ease;
}

/* While the modal closes, the poster flies back to its grid card: lift it
   above the fading glass cards and drop its glow so only the print travels. */
.closing .art {
  z-index: 1;
}

.closing .art::before {
  opacity: 0;
}

.art img {
  position: relative;
  aspect-ratio: 2 / 3;
  object-fit: cover;
  outline: 1px solid color-mix(in srgb, var(--color-chrome-fg) 15%, transparent);
  outline-offset: -1px;
  box-shadow:
    0 1rem 2.5rem rgb(0 0 0 / 40%),
    0 0.25rem 0.75rem rgb(0 0 0 / 25%);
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

.status-pill {
  padding: 0.125rem var(--space-xs);
  border: 1px solid var(--color-chrome-border);
  border-radius: var(--radius-full);
  font-size: var(--font-size-xs);
}

/* In-progress reads in the same accent as the resume bars. */
.status-pill.in-progress {
  border-color: color-mix(in srgb, var(--color-progress) 50%, transparent);
  color: var(--color-progress);
}

.summary {
  max-width: 72ch;
  line-height: var(--line-height-readable);
}

/* The one filled button on the screen: playing is the primary action. */
.play-button.button {
  border: 1px solid var(--color-chrome-fg);
  background: var(--color-chrome-fg);
  color: var(--color-chrome-bg);
}

.play-button.button:hover:not(:disabled),
.play-button.button:focus-visible {
  background: color-mix(in srgb, var(--color-chrome-fg) 85%, var(--color-chrome-bg));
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

/* Menu styles pierce the scope: reka nests the content inside its popper
   wrapper, so the classed element doesn't carry this component's scope attr. */
:deep(.menu-content) {
  z-index: 11;
  min-width: 11rem;
  padding: var(--space-2xs);
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  box-shadow: 0 0.75rem 2rem rgb(0 0 0 / 20%);
}

:deep(.menu-item) {
  padding: var(--space-xs) var(--space-s);
  font-size: var(--font-size-xs);
  cursor: pointer;
  outline: none;
}

:deep(.menu-item[data-highlighted]) {
  background: var(--color-chrome-hover);
}

/* Destructive actions read in red, separated from the routine items. */
:deep(.menu-item.danger) {
  color: #e5484d;
}

:deep(.menu-separator) {
  height: 1px;
  margin: var(--space-2xs) 0;
  background: var(--color-chrome-border);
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

.season-nav :deep(.button[data-state='on']) {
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

.season-toolbar {
  color: var(--color-chrome-fg-muted);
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

/* No hover on touch devices — keep the delete affordance visible. */
@media (hover: none) {
  .episode-delete {
    opacity: 1;
  }
}

.episode-delete:hover,
.episode-delete:focus-visible {
  border-color: #e5484d;
  background: color-mix(in srgb, #e5484d 12%, var(--color-chrome-bg));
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

  .season-group :deep(.episode-row) {
    grid-template-columns: 5rem minmax(0, 1fr);
  }
}
</style>
