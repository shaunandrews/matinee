<script setup lang="ts">
import type { DiscoveredPlexServer } from '../plex'
import Button from './Button.vue'

defineProps<{
  discoveredServers: DiscoveredPlexServer[]
  isConnecting: boolean
  isDiscovering: boolean
  error: string
}>()

const emit = defineEmits<{
  scan: []
  selectServer: [server: DiscoveredPlexServer]
}>()
</script>

<template>
  <main class="connect-screen grid place-items-start-center px-l py-2xl">
    <section class="connect-panel grid gap-l" aria-label="Find Plex server">
      <div class="brand hstack items-center gap-s">
        <img class="flex-none" src="/favicon.svg" alt="" aria-hidden="true" />
        <p class="eyebrow mb-0">Matinee</p>
      </div>
      <h1 class="mb-0">Find Plex</h1>

      <p v-if="isConnecting">Connecting to your saved Plex server...</p>
      <p v-else-if="isDiscovering">Scanning your local network...</p>
      <p v-else-if="discoveredServers.length">Select a Plex server.</p>
      <p v-else>No Plex servers found yet.</p>

      <div v-if="discoveredServers.length" class="discovered grid gap-m">
        <Button
          v-for="server in discoveredServers"
          :key="`${server.host}:${server.port}`"
          class="server-button grid gap-xs w-full px-s py-xs text-left"
          type="button"
          @click="emit('selectServer', server)"
        >
          <strong>{{ server.name }}</strong>
          <small>{{ server.serverUrl }}</small>
        </Button>
      </div>

      <Button class="px-s py-xs" type="button" :disabled="isDiscovering || isConnecting" @click="emit('scan')">
        {{ isDiscovering ? 'Scanning...' : 'Scan again' }}
      </Button>

      <p v-if="error" class="error p-m">{{ error }}</p>
    </section>
  </main>
</template>

<style scoped>
.connect-screen {
  min-height: 100svh;
}

.connect-panel {
  width: min(100%, 34rem);
}

.brand img {
  width: 3rem;
  height: 3rem;
}

.eyebrow {
  color: var(--color-chrome-fg-muted);
  font-size: var(--font-size-xs);
  text-transform: uppercase;
}

h1 {
  font-size: var(--font-size-xl);
}

.discovered small {
  color: var(--color-chrome-fg-muted);
}

.error {
  border: 1px solid var(--color-chrome-border);
  color: var(--color-chrome-fg);
}
</style>
