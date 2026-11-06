<script setup lang="ts">
import {
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogRoot,
  AlertDialogTitle,
} from 'reka-ui'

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

function requestCancel() {
  if (!props.busy) {
    emit('cancel')
  }
}

function onOpenChange(open: boolean) {
  if (!open) {
    requestCancel()
  }
}

function onEscapeKeyDown(event: KeyboardEvent) {
  if (props.busy) {
    event.preventDefault()
  }
}
</script>

<template>
  <AlertDialogRoot :open="true" @update:open="onOpenChange">
    <AlertDialogPortal>
      <AlertDialogOverlay class="confirm-backdrop" @click="requestCancel" />
      <AlertDialogContent
        class="confirm-dialog grid gap-m rounded-l p-xl"
        @escape-key-down="onEscapeKeyDown"
      >
        <AlertDialogTitle class="confirm-title">{{ title }}</AlertDialogTitle>
        <AlertDialogDescription class="confirm-message">{{ message }}</AlertDialogDescription>
        <p v-if="errorMessage" class="confirm-error" role="alert">{{ errorMessage }}</p>

        <div class="confirm-actions hstack items-center justify-end gap-s">
          <AlertDialogCancel class="confirm-button secondary px-m py-s rounded-s" :disabled="busy">
            Cancel
          </AlertDialogCancel>
          <button
            class="confirm-button danger px-m py-s rounded-s"
            type="button"
            :disabled="busy"
            @click="emit('confirm')"
          >
            {{ busy ? 'Deleting…' : confirmLabel }}
          </button>
        </div>
      </AlertDialogContent>
    </AlertDialogPortal>
  </AlertDialogRoot>
</template>

<style scoped>
.confirm-backdrop {
  position: fixed;
  inset: 0;
  /* Above every other layer (details modal is 9, floating player is 10) so a
     destructive confirmation is always the topmost, blocking surface. */
  z-index: 2000;
  background: rgb(0 0 0 / 55%);
  backdrop-filter: blur(2px);
}

.confirm-dialog {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 2001;
  width: min(28rem, calc(100vw - 2rem));
  transform: translate(-50%, -50%);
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
