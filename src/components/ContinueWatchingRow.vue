<script setup lang="ts">
import { ref } from 'vue'
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import type { PlexConnection, PlexMediaItem } from '../plex'
import { makePlexResourceUrl } from '../plex'
import { resumeFraction } from '../utils/media'
import Button from './Button.vue'
import Icon from './Icon.vue'

const props = defineProps<{
  items: PlexMediaItem[]
  connection: PlexConnection
}>()

const isOpen = ref(true)

const emit = defineEmits<{
  resume: [item: PlexMediaItem]
}>()

// Prefer the wide backdrop for a landscape card; fall back to the poster/still.
function cardImage(item: PlexMediaItem) {
  return makePlexResourceUrl(props.connection, item.art || item.thumb)
}

function cardTitle(item: PlexMediaItem) {
  return item.type === 'episode' ? item.grandparentTitle || item.title : item.title
}

function cardSubtitle(item: PlexMediaItem) {
  if (item.type === 'episode') {
    const code = item.parentIndex && item.index ? `S${item.parentIndex}·E${item.index}` : ''

    return [code, item.title].filter(Boolean).join(' · ')
  }

  return item.year || ''
}
</script>

<template>
  <CollapsibleRoot
    v-model:open="isOpen"
    as="section"
    class="continue-watching grid gap-s min-w-0 w-full"
    aria-label="Continue watching"
  >
    <CollapsibleTrigger class="cw-heading hstack items-center gap-2xs">
      <Icon name="chevron-right" class="cw-chevron" :class="{ open: isOpen }" />
      Continue Watching
    </CollapsibleTrigger>

    <CollapsibleContent class="cw-track hstack gap-m overflow-x-auto pb-xs">
      <Button
        v-for="item in items"
        :key="item.ratingKey"
        class="cw-card grid gap-xs flex-none p-0 text-left"
        type="button"
        @click="emit('resume', item)"
      >
        <span class="cw-thumb-frame rounded-s block overflow-hidden w-full">
          <img
            v-if="cardImage(item)"
            class="w-full h-full"
            :src="cardImage(item)"
            :alt="`${cardTitle(item)} still`"
            loading="lazy"
          />
          <span v-else class="cw-thumb-fallback grid place-items-center w-full h-full">{{ cardTitle(item).slice(0, 1) }}</span>

          <span class="cw-play grid place-items-center" aria-hidden="true">
            <Icon name="play-fill" />
          </span>

          <span v-if="resumeFraction(item) > 0" class="cw-resume-bar" aria-hidden="true">
            <span class="cw-resume-fill block h-full" :style="{ width: `${resumeFraction(item) * 100}%` }" />
          </span>
        </span>

        <span class="cw-copy grid gap-2xs min-w-0">
          <strong class="overflow-hidden whitespace-nowrap">{{ cardTitle(item) }}</strong>
          <small v-if="cardSubtitle(item)" class="overflow-hidden whitespace-nowrap">{{ cardSubtitle(item) }}</small>
        </span>
      </Button>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>

<style scoped>
.cw-heading {
  justify-self: start;
  border: 0;
  padding: 0;
  background: transparent;
  font-size: var(--font-size-sm);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--color-chrome-fg-muted);
  cursor: pointer;
}

.cw-heading:hover,
.cw-heading:focus-visible {
  color: var(--color-chrome-fg);
}

.cw-chevron {
  font-size: var(--font-size-xs);
  transition: transform 150ms ease-out;
}

.cw-chevron.open {
  transform: rotate(90deg);
}

@media (prefers-reduced-motion: reduce) {
  .cw-chevron {
    transition: none;
  }
}

.cw-track {
  /* Edge padding keeps the focus ring and shadow of the first/last card visible. */
  scroll-padding-inline: var(--space-l);
  /* Contain horizontal over-scroll so swiping past the end doesn't trigger the
     browser's back gesture or chain to the page. */
  overscroll-behavior-x: contain;
}

.cw-card {
  width: 15rem;
  padding: 0;
  border: 0;
  background: transparent;
}

.cw-card:hover,
.cw-card:focus-visible {
  background: transparent;
}

.cw-thumb-frame {
  position: relative;
  aspect-ratio: 16 / 9;
  border: 1px solid var(--color-chrome-border);
  background: color-mix(in srgb, var(--color-chrome-fg) 8%, transparent);
}

.cw-card:hover .cw-thumb-frame,
.cw-card:focus-visible .cw-thumb-frame {
  border-color: var(--color-chrome-fg);
}

.cw-thumb-frame img,
.cw-thumb-fallback {
  object-fit: cover;
}

.cw-thumb-fallback {
  color: var(--color-chrome-fg-muted);
  font-size: var(--font-size-xl);
  font-weight: 700;
}

.cw-play {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 2.75rem;
  height: 2.75rem;
  transform: translate(-50%, -50%);
  border-radius: var(--radius-full);
  background: rgb(0 0 0 / 55%);
  color: #fff;
  font-size: var(--font-size-lg);
  opacity: 0;
  transition: opacity 150ms ease-out;
}

.cw-card:hover .cw-play,
.cw-card:focus-visible .cw-play {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .cw-play {
    transition: none;
  }
}

.cw-resume-bar {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 0.375rem;
  background: var(--color-progress-track);
}

.cw-resume-fill {
  background: var(--color-progress);
}

.cw-copy strong {
  font-size: var(--font-size-sm);
}

.cw-copy small {
  color: var(--color-chrome-fg-muted);
}

.cw-copy strong,
.cw-copy small {
  text-overflow: ellipsis;
}
</style>
