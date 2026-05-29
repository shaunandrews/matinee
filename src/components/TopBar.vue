<script setup lang="ts">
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
</script>

<template>
  <header class="topbar hstack items-center justify-between w-full">
    <div class="topbar-start">
      <a class="brand inline-flex flex-none" href="/" aria-label="Matinee home">
        <img class="w-full h-full" src="/favicon.svg" alt="" aria-hidden="true" />
      </a>
    </div>

    <div class="topbar-center">
      <nav class="libraries hstack flex-wrap gap-s justify-center" aria-label="Libraries" role="tablist">
        <Button
          v-for="library in libraries"
          :key="library.key"
          :class="[{ active: library.key === selectedLibraryKey }]"
          :aria-selected="library.key === selectedLibraryKey"
          role="tab"
          type="button"
          @click="emit('selectLibrary', library.key)"
        >
          <span>{{ library.title }}</span>
        </Button>
      </nav>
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

</style>
