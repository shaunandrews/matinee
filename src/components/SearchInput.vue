<script setup lang="ts">
import Icon from './Icon.vue'

withDefaults(
  defineProps<{
    modelValue: string
    disabled?: boolean
    placeholder?: string
    label?: string
  }>(),
  {
    disabled: false,
    placeholder: 'Search',
    label: 'Search',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()
</script>

<template>
  <label class="search-input-shell hstack items-center gap-s min-w-0 rounded-s px-m py-s">
    <Icon name="search" />
    <input
      :value="modelValue"
      class="search-input min-w-0"
      type="search"
      :placeholder="placeholder"
      :disabled="disabled"
      :aria-label="label"
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
  </label>
</template>

<style scoped>
.search-input-shell {
  width: min(22rem, 38vw);
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg);
}

.search-input-shell:focus-within {
  border-color: var(--color-chrome-fg);
  outline: 2px solid color-mix(in srgb, var(--color-chrome-fg) 12%, transparent);
  outline-offset: 2px;
}

.search-input-shell :deep(.icon) {
  color: var(--color-chrome-fg-muted);
}

.search-input {
  width: 100%;
  border: 0;
  outline: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}
</style>
