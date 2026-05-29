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
  <button class="button px-m py-s rounded-s min-w-0" :type="type">
    <slot />
  </button>
</template>

<style scoped>
.button {
  font: inherit;
  color: inherit;
  cursor: pointer;
  border: none;
  background: none;
}

.button:hover {
  background: var(--color-chrome-hover);
}

.button:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.button.active {
  background: var(--color-chrome-hover);
}
</style>
