<script setup lang="ts">
import type { PlexLibrarySection } from '../plex'
import Button from './Button.vue'

defineProps<{
  libraries: PlexLibrarySection[]
  selectedLibraryKey: string
}>()

const emit = defineEmits<{
  selectLibrary: [key: string]
}>()
</script>

<template>
  <header class="topbar">
    <nav class="libraries" aria-label="Libraries" role="tablist">
      <Button
        v-for="library in libraries"
        :key="library.key"
        :class="{ active: library.key === selectedLibraryKey }"
        :aria-selected="library.key === selectedLibraryKey"
        role="tab"
        type="button"
        @click="emit('selectLibrary', library.key)"
      >
        <span>{{ library.title }}</span>
      </Button>
    </nav>
  </header>
</template>

<style scoped>
.topbar {
  display: flex;
  justify-content: center;
}

.libraries {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-s);
  justify-content: center;
}
</style>
