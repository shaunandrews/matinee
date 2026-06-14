<script setup lang="ts">
import Icon from './Icon.vue'
import { useChat } from '../composables/useChat'

const { open, toggle } = useChat()
</script>

<template>
  <button
    class="chat-fab"
    :class="{ open }"
    @click="toggle()"
    :aria-label="open ? 'Close assistant' : 'Open assistant'"
  >
    <Icon :name="open ? 'x-lg' : 'chat-dots-fill'" />
  </button>
</template>

<style scoped>
.chat-fab {
  position: fixed;
  right: var(--space-l);
  bottom: var(--space-l);
  z-index: 1001;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border: 1px solid var(--color-chrome-border);
  border-radius: var(--radius-full);
  background: var(--color-chrome-bg);
  color: inherit;
  font-size: var(--font-size-lg);
  cursor: pointer;
  box-shadow: 0 6px 20px rgb(0 0 0 / 25%);
}

.chat-fab:hover {
  background: var(--color-chrome-hover);
}

@media (max-width: 640px) {
  .chat-fab {
    bottom: calc(var(--space-l) + env(safe-area-inset-bottom));
    right: calc(var(--space-l) + env(safe-area-inset-right));
  }

  /* The full-screen chat sheet has its own close button, so the FAB would just
     overlap the composer. Hide it while the sheet is open. */
  .chat-fab.open {
    display: none;
  }
}
</style>
