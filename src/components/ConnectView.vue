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
  <main class="connect-screen">
    <section class="connect-panel" aria-label="Find Plex server">
      <p class="eyebrow">Matinee</p>
      <h1>Find Plex</h1>

      <p v-if="isConnecting">Connecting to your saved Plex server...</p>
      <p v-else-if="isDiscovering">Scanning your local network...</p>
      <p v-else-if="discoveredServers.length">Select a Plex server.</p>
      <p v-else>No Plex servers found yet.</p>

      <div v-if="discoveredServers.length" class="discovered">
        <Button
          v-for="server in discoveredServers"
          :key="`${server.host}:${server.port}`"
          type="button"
          @click="emit('selectServer', server)"
        >
          <strong>{{ server.name }}</strong>
          <small>{{ server.serverUrl }}</small>
        </Button>
      </div>

      <Button type="button" :disabled="isDiscovering || isConnecting" @click="emit('scan')">
        {{ isDiscovering ? 'Scanning...' : 'Scan again' }}
      </Button>

      <p v-if="error" class="error">{{ error }}</p>
    </section>
  </main>
</template>

<style scoped>
.connect-screen {
  display: grid;
  min-height: 100svh;
  place-items: start center;
  padding: var(--space-2xl) var(--space-l);
}

.connect-panel {
  display: grid;
  gap: var(--space-l);
  width: min(100%, 34rem);
}

.eyebrow {
  margin-bottom: var(--space-xs);
  color: var(--color-muted);
  font-size: var(--font-size-xs);
  text-transform: uppercase;
}

h1 {
  margin-bottom: 0;
  font-size: var(--font-size-xl);
}

.discovered {
  display: grid;
  gap: var(--space-m);
}

.discovered :deep(.button) {
  display: grid;
  gap: var(--space-xs);
  width: 100%;
  text-align: left;
}

.discovered small {
  color: var(--color-muted);
}

.error {
  border: 1px solid var(--color-danger-border);
  padding: var(--space-m);
  color: var(--color-danger-text);
}
</style>
