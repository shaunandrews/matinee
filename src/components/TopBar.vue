<script setup lang="ts">
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import type { PlexLibrarySection } from '../plex'
import Button from './Button.vue'
import SearchInput from './SearchInput.vue'

defineProps<{
  libraries: PlexLibrarySection[]
  selectedLibraryKey: string
  query: string
  isSearchDisabled: boolean
}>()

const emit = defineEmits<{
  selectLibrary: [key: string]
  updateQuery: [query: string]
}>()

// A toggle group can emit undefined when the active item is clicked again;
// a library must always stay selected, so ignore deselections.
function onLibraryChange(key: unknown) {
  if (typeof key === 'string' && key) {
    emit('selectLibrary', key)
  }
}
</script>

<template>
  <header class="topbar hstack items-center justify-between w-full">
    <div class="topbar-start">
      <a class="brand inline-flex flex-none" href="/" aria-label="Matinee home">
        <img class="w-full h-full" src="/favicon.svg" alt="" aria-hidden="true" />
      </a>
    </div>

    <div class="topbar-center">
      <ToggleGroupRoot
        as="nav"
        type="single"
        class="libraries hstack flex-wrap gap-s justify-center"
        aria-label="Libraries"
        :model-value="selectedLibraryKey"
        @update:model-value="onLibraryChange"
      >
        <ToggleGroupItem v-for="library in libraries" :key="library.key" :value="library.key" as-child>
          <Button>
            <span>{{ library.title }}</span>
          </Button>
        </ToggleGroupItem>
      </ToggleGroupRoot>
    </div>

    <div class="topbar-end hstack items-center gap-m">
      <SearchInput
        :model-value="query"
        :disabled="isSearchDisabled"
        placeholder="Search all libraries"
        label="Search all libraries"
        @update:model-value="emit('updateQuery', $event)"
      />

      <slot name="end" />
    </div>
  </header>
</template>

<style scoped>
.topbar {
  position: relative;
  width: 100%;
  min-height: 2.5rem;
}

.topbar-start,
.topbar-end {
  position: relative;
  z-index: 1;
}

.topbar-center {
  position: absolute;
  top: 50%;
  left: 50%;
  max-width: calc(100% - 7rem);
  transform: translate(-50%, -50%);
}

.brand {
  width: 2.5rem;
  height: 2.5rem;
}

.libraries :deep(.button[data-state='on']) {
  background: var(--color-chrome-hover);
}

@media (max-width: 640px) {
  .topbar {
    flex-wrap: wrap;
    row-gap: var(--space-s);
    min-height: 0;
  }

  /* Pull the library tabs out of absolute centering (which overflows on a
     phone) and onto their own full-width, horizontally scrollable row. */
  .topbar-center {
    position: static;
    inset: auto;
    order: 3;
    width: 100%;
    max-width: 100%;
    transform: none;
  }

  .libraries {
    flex-wrap: nowrap;
    justify-content: flex-start;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    /* Keep over-scroll from triggering back-nav, and let tabs snap so the active
       one doesn't come to rest half-clipped at the row edge. */
    overscroll-behavior-x: contain;
    scroll-padding-inline: var(--space-s);
    scroll-snap-type: x proximity;
  }

  .libraries :deep(.button) {
    scroll-snap-align: start;
  }

  /* Brand stays top-left; search + disk badge fill the rest of row one. */
  .topbar-end {
    order: 2;
    flex: 1 1 auto;
    min-width: 0;
    justify-content: flex-end;
  }

  .topbar-end :deep(.search-input-shell) {
    width: auto;
    flex: 1 1 auto;
  }
}
</style>
