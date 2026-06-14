<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Button from './Button.vue'
import Icon from './Icon.vue'
import ChatMessage from './ChatMessage.vue'
import { useChat } from '../composables/useChat'
import { useBodyScrollLock } from '../composables/useBodyScrollLock'
import { useSpeechRecognition } from '../composables/useSpeechRecognition'

const { open, busy, messages, needsAuth, setToken, send, stop, newChat, toggle } = useChat()

const tokenDraft = ref('')
function saveToken() {
  const value = tokenDraft.value.trim()
  if (!value) return
  void setToken(value)
  tokenDraft.value = ''
}

// Lock the page behind the sheet only on mobile, where the panel is full-screen.
// On desktop it's a small floating box and the library should keep scrolling.
const isMobile = ref(false)
let mql: MediaQueryList | null = null
function syncIsMobile() {
  isMobile.value = mql?.matches ?? false
}

// Track the visible viewport height so the full-screen mobile sheet can size
// itself to the area *above* the on-screen keyboard. `100dvh` is spec'd to
// ignore the virtual keyboard, so without this the sheet stays full height and
// the library grid shows through the gap the keyboard leaves.
const viewport = ref<{ top: number; height: number } | null>(null)
function syncViewport() {
  const vv = window.visualViewport
  // offsetTop tracks how far the keyboard has pushed the visible region down;
  // height is the area above the keyboard. Together they pin the sheet exactly
  // over what's visible so no library shows through.
  viewport.value = vv ? { top: Math.round(vv.offsetTop), height: Math.round(vv.height) } : null
}

// Drive the sheet position+height on mobile only; desktop keeps its CSS floating
// box, and browsers without visualViewport fall back to the CSS `100dvh`.
const sheetStyle = computed(() =>
  isMobile.value && viewport.value
    ? { top: `${viewport.value.top}px`, height: `${viewport.value.height}px` }
    : {},
)

onMounted(() => {
  mql = window.matchMedia('(max-width: 640px)')
  syncIsMobile()
  mql.addEventListener('change', syncIsMobile)
  syncViewport()
  window.visualViewport?.addEventListener('resize', syncViewport)
  window.visualViewport?.addEventListener('scroll', syncViewport)
})
onBeforeUnmount(() => {
  mql?.removeEventListener('change', syncIsMobile)
  window.visualViewport?.removeEventListener('resize', syncViewport)
  window.visualViewport?.removeEventListener('scroll', syncViewport)
})
useBodyScrollLock(computed(() => open.value && isMobile.value))

const draft = ref('')
const listEl = ref<HTMLElement | null>(null)
const inputEl = ref<HTMLTextAreaElement | null>(null)

const examples = ["What'd I download recently?", "What's on deck in Plex?", 'Grab the latest episode of Severance']

async function scrollToBottom() {
  await nextTick()
  if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
}

// Grow the composer to fit its content (capped by max-height in CSS, past which
// it scrolls). Account for the border so border-box sizing doesn't leave a sliver.
function autosize() {
  const el = inputEl.value
  if (!el) return
  el.style.height = 'auto'
  const border = el.offsetHeight - el.clientHeight
  el.style.height = `${el.scrollHeight + border}px`
}

watch(() => messages.value.map((m) => m.content).join('|'), scrollToBottom)
watch(() => messages.value.length, scrollToBottom)
// Resize on every draft change — covers typing, voice dictation, example chips,
// and clearing after send.
watch(draft, () => void nextTick(autosize))
onMounted(autosize)

// Voice dictation. The button only renders where the Web Speech API exists; in
// the installed PWA it falls back to the iOS keyboard mic. `voiceBase` is the
// draft text captured when a session starts, so dictation appends rather than
// clobbering whatever was already typed.
let voiceBase = ''
const {
  supported: micSupported,
  listening: micListening,
  start: micStart,
  stop: micStop,
} = useSpeechRecognition({
  onResult: (text) => {
    draft.value = voiceBase ? `${voiceBase} ${text}` : text
  },
})

function toggleMic() {
  if (micListening.value) {
    micStop()
    return
  }
  voiceBase = draft.value.trim()
  micStart()
}

function submit() {
  const text = draft.value.trim()
  if (!text || busy.value) return
  if (micListening.value) micStop()
  draft.value = ''
  void send(text)
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    submit()
  }
}
</script>

<template>
  <section v-if="open" class="chat-panel vstack" :style="sheetStyle" aria-label="Claude assistant">
    <header class="chat-header hstack items-center justify-between gap-s px-m py-s">
      <span class="chat-title hstack items-center gap-2xs"><Icon name="stars" /> Assistant</span>
      <span class="hstack items-center gap-2xs">
        <Button @click="newChat()" :disabled="busy" title="New chat"><Icon name="plus-lg" /></Button>
        <Button @click="toggle()" title="Close"><Icon name="x-lg" /></Button>
      </span>
    </header>

    <div ref="listEl" class="chat-list vstack gap-m flex-1 px-m py-m">
      <div v-if="!messages.length" class="chat-empty vstack gap-s">
        <p class="chat-empty-title">Ask me about your library.</p>
        <button
          v-for="(ex, i) in examples"
          :key="i"
          class="chat-example text-left rounded-s px-s py-xs"
          @click="draft = ex"
        >
          {{ ex }}
        </button>
      </div>

      <ChatMessage
        v-for="(m, i) in messages"
        :key="i"
        :role="m.role"
        :content="m.content"
        :tools="m.tools"
        :streaming="m.streaming"
      />
    </div>

    <div v-if="needsAuth" class="chat-auth vstack gap-2xs px-m py-s">
      <span class="chat-auth-title">This assistant needs an access token.</span>
      <form class="hstack items-center gap-s" @submit.prevent="saveToken">
        <input
          v-model="tokenDraft"
          type="password"
          class="chat-input flex-1 rounded-s px-s py-xs"
          placeholder="Access token"
          autocomplete="off"
        />
        <Button type="submit" :disabled="!tokenDraft.trim()" title="Save token"><Icon name="check-lg" /></Button>
      </form>
    </div>

    <form class="chat-composer hstack items-end gap-s px-m py-s" @submit.prevent="submit">
      <textarea
        ref="inputEl"
        v-model="draft"
        class="chat-input flex-1 rounded-s px-s py-xs"
        rows="1"
        :placeholder="micListening ? 'Listening…' : 'Message Claude…'"
        :disabled="busy"
        @keydown="onKeydown"
        @focus="scrollToBottom"
      />
      <Button
        v-if="micSupported"
        type="button"
        class="chat-mic"
        :class="{ listening: micListening }"
        :disabled="busy"
        :aria-pressed="micListening"
        :title="micListening ? 'Stop dictation' : 'Dictate'"
        :aria-label="micListening ? 'Stop dictation' : 'Start voice dictation'"
        @click="toggleMic"
      >
        <Icon :name="micListening ? 'mic-fill' : 'mic'" />
      </Button>
      <Button v-if="busy" type="button" @click="stop()" title="Stop"><Icon name="stop-fill" /></Button>
      <Button v-else type="submit" :disabled="!draft.trim()" title="Send"><Icon name="send" /></Button>
    </form>
  </section>
</template>

<style scoped>
.chat-panel {
  position: fixed;
  right: var(--space-l);
  bottom: calc(var(--space-l) + 64px);
  z-index: 1000;
  width: min(380px, calc(100vw - 2 * var(--space-l)));
  height: min(70vh, 640px);
  background: var(--color-chrome-bg);
  border: 1px solid var(--color-chrome-border);
  border-radius: var(--radius-l);
  box-shadow: 0 12px 40px rgb(0 0 0 / 25%);
  overflow: hidden;
}

/* Vertical scroll only — never sideways — and keep over-scroll from chaining to
   the page (or the library behind the desktop floating panel). */
.chat-list {
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.chat-header {
  border-bottom: 1px solid var(--color-chrome-border);
}

.chat-title {
  font-weight: 600;
}

.chat-empty-title {
  margin: 0;
  color: var(--color-chrome-fg-muted);
}

.chat-example {
  border: 1px solid var(--color-chrome-border);
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.chat-example:hover {
  background: var(--color-chrome-hover);
}

.chat-composer {
  border-top: 1px solid var(--color-chrome-border);
}

.chat-auth {
  border-top: 1px solid var(--color-chrome-border);
}

.chat-auth-title {
  font-size: var(--font-size-xs);
  color: var(--color-chrome-fg-muted);
}

.chat-input {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: inherit;
  resize: none;
  /* Auto-grows via JS up to this cap, then scrolls. */
  max-height: 120px;
  overflow-y: auto;
  font: inherit;
}

/* Recording state: red icon + a soft pulsing ring. */
.chat-mic.listening {
  color: #e5484d;
  border-color: #e5484d;
  animation: chat-mic-pulse 1.4s ease-out infinite;
}

@keyframes chat-mic-pulse {
  0% {
    box-shadow: 0 0 0 0 rgb(229 72 77 / 45%);
  }

  100% {
    box-shadow: 0 0 0 8px rgb(229 72 77 / 0%);
  }
}

@media (prefers-reduced-motion: reduce) {
  .chat-mic.listening {
    animation: none;
  }
}

/* On a phone the floating box becomes a full-screen sheet: header pinned top,
   messages scroll, composer pinned to the bottom above the home bar so the
   keyboard never hides it. */
@media (max-width: 640px) {
  .chat-panel {
    inset: 0;
    width: 100%;
    height: 100dvh;
    max-height: none;
    border: 0;
    border-radius: 0;
  }

  .chat-header {
    padding-top: calc(var(--space-s) + env(safe-area-inset-top));
  }

  .chat-composer {
    padding-bottom: calc(var(--space-s) + env(safe-area-inset-bottom));
  }

  /* Comfortable touch targets for the composer's send/stop buttons. */
  .chat-composer :deep(.button) {
    min-width: 44px;
    min-height: 44px;
  }
}
</style>
