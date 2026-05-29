<script setup lang="ts">
defineProps<{
  name: string
}>()
</script>

<template>
  <i class="icon bi" :class="`bi-${name}`" aria-hidden="true" />
</template>

<style scoped>
.icon {
  display: inline-flex;
  line-height: 1;
}
</style>
