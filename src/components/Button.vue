<script setup lang="ts">
withDefaults(
  defineProps<{
    type?: 'button' | 'submit' | 'reset'
  }>(),
  {
    type: 'button',
  },
)
</script>

<template>
  <button class="button" :type="type">
    <slot />
  </button>
</template>

<style scoped>
.button {
  min-width: 0;
  padding: var(--space-xs) var(--space-s);
  font: inherit;
  color: inherit;
  cursor: pointer;
}

.button:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}
</style>
