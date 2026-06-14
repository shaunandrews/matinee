<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    title: string
    message: string
    confirmLabel?: string
    busy?: boolean
    errorMessage?: string
  }>(),
  {
    confirmLabel: 'Delete',
    busy: false,
    errorMessage: '',
  },
)

const emit = defineEmits<{
  confirm: []
  cancel: []
}>()

const cancelButton = ref<HTMLButtonElement | null>(null)

function requestCancel() {
  if (!props.busy) {
    emit('cancel')
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.stopPropagation()
    requestCancel()
  }
}

onMounted(() => {
  // Capture phase so Escape closes this dialog before any underlying handler.
  window.addEventListener('keydown', onKeydown, true)
  // Default focus to Cancel — the safe choice for a destructive action.
  cancelButton.value?.focus()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown, true)
})
</script>

<template>
  <Teleport to="body">
    <div class="confirm-layer grid place-items-center">
      <div class="confirm-backdrop" @click="requestCancel" />
      <div
        class="confirm-dialog grid gap-m rounded-l p-xl"
        role="alertdialog"
        aria-modal="true"
        :aria-label="title"
      >
        <h2 class="confirm-title">{{ title }}</h2>
        <p class="confirm-message">{{ message }}</p>
        <p v-if="errorMessage" class="confirm-error" role="alert">{{ errorMessage }}</p>

        <div class="confirm-actions hstack items-center justify-end gap-s">
          <button
            ref="cancelButton"
            class="confirm-button secondary px-m py-s rounded-s"
            type="button"
            :disabled="busy"
            @click="requestCancel"
          >
            Cancel
          </button>
          <button
            class="confirm-button danger px-m py-s rounded-s"
            type="button"
            :disabled="busy"
            @click="emit('confirm')"
          >
            {{ busy ? 'Deleting…' : confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.confirm-layer {
  position: fixed;
  inset: 0;
  /* Above every other layer (details modal is 8, chat is 1001) so a destructive
     confirmation is always the topmost, blocking surface. */
  z-index: 2000;
}

.confirm-backdrop {
  position: absolute;
  inset: 0;
  background: rgb(0 0 0 / 55%);
  backdrop-filter: blur(2px);
}

.confirm-dialog {
  position: relative;
  z-index: 1;
  width: min(28rem, calc(100vw - 2rem));
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  box-shadow: 0 1rem 3rem rgb(0 0 0 / 35%);
}

.confirm-title {
  font-size: var(--font-size-lg);
}

.confirm-message {
  color: var(--color-chrome-fg-muted);
  line-height: var(--line-height-readable);
}

.confirm-error {
  color: #e5484d;
  font-size: var(--font-size-sm);
  line-height: var(--line-height-readable);
}

.confirm-button {
  font: inherit;
  cursor: pointer;
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: var(--color-chrome-fg);
}

.confirm-button:hover:not(:disabled),
.confirm-button:focus-visible {
  border-color: var(--color-chrome-fg);
}

.confirm-button.danger {
  border-color: #e5484d;
  background: #e5484d;
  color: #fff;
}

.confirm-button.danger:hover:not(:disabled),
.confirm-button.danger:focus-visible {
  background: #d63a3f;
  border-color: #d63a3f;
}

.confirm-button:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}
</style>
