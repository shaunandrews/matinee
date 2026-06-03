<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import Button from './Button.vue'
import Icon from './Icon.vue'
import ChatMessage from './ChatMessage.vue'
import { useChat } from '../composables/useChat'

const { open, busy, messages, send, stop, newChat, toggle } = useChat()

const draft = ref('')
const listEl = ref<HTMLElement | null>(null)

const examples = ["What'd I download recently?", "What's on deck in Plex?", 'Grab the latest episode of Severance']

async function scrollToBottom() {
  await nextTick()
  if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
}

watch(() => messages.value.map((m) => m.content).join('|'), scrollToBottom)
watch(() => messages.value.length, scrollToBottom)

function submit() {
  const text = draft.value.trim()
  if (!text || busy.value) return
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
  <section v-if="open" class="chat-panel vstack" aria-label="Claude assistant">
    <header class="chat-header hstack items-center justify-between gap-s px-m py-s">
      <span class="chat-title hstack items-center gap-2xs"><Icon name="stars" /> Assistant</span>
      <span class="hstack items-center gap-2xs">
        <Button @click="newChat()" :disabled="busy" title="New chat"><Icon name="plus-lg" /></Button>
        <Button @click="toggle()" title="Close"><Icon name="x-lg" /></Button>
      </span>
    </header>

    <div ref="listEl" class="chat-list vstack gap-m flex-1 overflow-auto px-m py-m">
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

    <form class="chat-composer hstack items-end gap-s px-m py-s" @submit.prevent="submit">
      <textarea
        v-model="draft"
        class="chat-input flex-1 rounded-s px-s py-xs"
        rows="1"
        placeholder="Message Claude…"
        :disabled="busy"
        @keydown="onKeydown"
      />
      <Button v-if="busy" type="button" class="chat-send" @click="stop()" title="Stop"><Icon name="stop-fill" /></Button>
      <Button v-else type="submit" class="chat-send" :disabled="!draft.trim()" title="Send"><Icon name="send" /></Button>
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

.chat-input {
  border: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
  color: inherit;
  resize: none;
  max-height: 120px;
  font: inherit;
}
</style>
