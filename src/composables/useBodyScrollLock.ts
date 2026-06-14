import { onBeforeUnmount, watch, type Ref } from 'vue'

// Ref-counted body scroll lock so independent overlays (the details modal and the
// mobile chat sheet) can each request a lock without clobbering each other: the
// body only unlocks once every requester has released.
let lockCount = 0

function syncBodyClass() {
  document.body.classList.toggle('scroll-locked', lockCount > 0)
}

export function useBodyScrollLock(active: Ref<boolean>) {
  let held = false

  function set(next: boolean) {
    if (next === held) {
      return
    }

    held = next
    lockCount = Math.max(0, lockCount + (next ? 1 : -1))
    syncBodyClass()
  }

  watch(active, set, { immediate: true })
  // Release on unmount so a teleported overlay that vanishes can't strand the lock.
  onBeforeUnmount(() => set(false))
}
