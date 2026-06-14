<script setup lang="ts">
import { computed } from 'vue'
import Icon from './Icon.vue'
import { renderMarkdown } from '../utils/markdown'

const props = defineProps<{
  role: 'user' | 'assistant'
  content: string
  tools: string[]
  streaming: boolean
}>()

const html = computed(() => (props.role === 'assistant' && props.content ? renderMarkdown(props.content) : ''))
</script>

<template>
  <div class="chat-message vstack gap-2xs" :class="role">
    <div v-if="tools.length" class="chat-tools vstack gap-2xs">
      <span v-for="(tool, i) in tools" :key="i" class="chat-tool hstack items-center gap-2xs px-s py-2xs rounded-s">
        <Icon name="tools" />
        <span class="chat-tool-label min-w-0">{{ tool }}</span>
      </span>
    </div>

    <div v-if="role === 'assistant' && content" class="chat-bubble assistant px-s py-xs rounded-m" v-html="html" />
    <div v-else-if="role === 'user'" class="chat-bubble user px-s py-xs rounded-m">{{ content }}</div>
    <div v-if="streaming && !content" class="chat-bubble assistant typing px-s py-xs rounded-m">●●●</div>
  </div>
</template>

<style scoped>
.chat-message.user {
  align-items: flex-end;
}

.chat-message.assistant {
  align-items: flex-start;
}

.chat-bubble {
  max-width: 85%;
  line-height: var(--line-height-readable);
  word-break: break-word;
}

.chat-bubble.user {
  background: var(--color-chrome-hover);
}

.chat-bubble.assistant {
  background: color-mix(in srgb, var(--color-chrome-fg) 4%, transparent);
}

.chat-bubble :deep(p) {
  margin: 0;
}

.chat-bubble :deep(p + p) {
  margin-top: var(--space-xs);
}

.chat-bubble :deep(pre) {
  overflow-x: auto;
  padding: var(--space-s);
  border-radius: var(--radius-s);
  background: var(--color-chrome-hover);
}

.chat-bubble :deep(code) {
  font-size: var(--font-size-xs);
}

.chat-bubble :deep(ul),
.chat-bubble :deep(ol) {
  margin: var(--space-2xs) 0;
  padding-left: var(--space-l);
}

/* Cap the tool group to the message width. Without this the group shrink-wraps
   to its widest chip's intrinsic (nowrap) width, so the chip's own max-width:100%
   has nothing real to resolve against and long labels force horizontal scroll. */
.chat-tools {
  max-width: 100%;
}

.chat-tool {
  font-size: var(--font-size-2xs);
  color: var(--color-chrome-fg-muted);
  background: var(--color-chrome-hover);
  max-width: 100%;
}

.chat-tool-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.typing {
  color: var(--color-chrome-fg-muted);
  letter-spacing: 0.15em;
}
</style>
