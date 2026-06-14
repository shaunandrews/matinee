<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { formatBytes } from '../utils/media'
import Icon from './Icon.vue'

type ServerStorage = {
  total: number
  used: number
  free: number
  percentUsed: number
}

// Poll cadence for refreshing free space. The server caches for ~60s, so this
// is the effective refresh rate the user sees.
const REFRESH_MS = 5 * 60 * 1000
// Fullness thresholds that drive the color treatment.
const WARN_PERCENT = 80
const DANGER_PERCENT = 90

const storage = ref<ServerStorage | null>(null)
const hasError = ref(false)
let timer: ReturnType<typeof setInterval> | undefined

const level = computed<'ok' | 'warn' | 'danger'>(() => {
  const percent = storage.value?.percentUsed ?? 0

  if (percent >= DANGER_PERCENT) {
    return 'danger'
  }

  if (percent >= WARN_PERCENT) {
    return 'warn'
  }

  return 'ok'
})

const freeLabel = computed(() => (storage.value ? `${formatBytes(storage.value.free)} free` : ''))

async function loadStorage() {
  try {
    const response = await fetch('/api/storage')

    if (!response.ok) {
      throw new Error(`Storage request failed: ${response.status}`)
    }

    storage.value = (await response.json()) as ServerStorage
    hasError.value = false
  } catch {
    hasError.value = true
  }
}

onMounted(() => {
  void loadStorage()
  timer = setInterval(() => void loadStorage(), REFRESH_MS)
})

onBeforeUnmount(() => {
  if (timer) {
    clearInterval(timer)
  }
})
</script>

<template>
  <div
    v-if="storage && !hasError"
    class="disk-status hstack items-center gap-xs flex-none"
    :class="`is-${level}`"
    :title="`${storage.percentUsed}% of ${formatBytes(storage.total)} used on the media server`"
  >
    <Icon class="disk-icon" name="hdd" />
    <span class="disk-figures vstack">
      <span class="disk-percent">{{ storage.percentUsed }}% full</span>
      <span class="disk-free">{{ freeLabel }}</span>
    </span>
  </div>
</template>

<style scoped>
.disk-status {
  --disk-color: var(--color-chrome-fg-muted);
  color: var(--disk-color);
  line-height: 1.1;
}

.disk-status.is-warn {
  --disk-color: var(--color-progress);
}

.disk-status.is-danger {
  --disk-color: #e5484d;
}

.disk-icon {
  font-size: var(--font-size-md);
  color: var(--disk-color);
}

.disk-percent {
  font-size: var(--font-size-xs);
  font-weight: 600;
  color: var(--disk-color);
  white-space: nowrap;
}

.disk-free {
  font-size: var(--font-size-2xs);
  color: var(--color-chrome-fg-muted);
  white-space: nowrap;
}
</style>
