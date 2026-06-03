import { ref } from 'vue'

export type UiChatMessage = {
  role: 'user' | 'assistant'
  content: string
  tools: string[]
  streaming: boolean
}

const open = ref(false)
const busy = ref(false)
const messages = ref<UiChatMessage[]>([])
let loaded = false
let controller: AbortController | null = null

async function loadHistory() {
  try {
    const res = await fetch('/api/chat/history')
    if (!res.ok) return
    const data = (await res.json()) as {
      messages?: Array<{ role: 'user' | 'assistant'; content: string; tools?: string[] }>
    }
    messages.value = (data.messages ?? []).map((m) => ({
      role: m.role,
      content: m.content,
      tools: m.tools ?? [],
      streaming: false,
    }))
  } catch {
    // Empty or unreachable — leave the thread empty.
  }
}

function toggle() {
  open.value = !open.value
  if (open.value && !loaded) {
    loaded = true
    void loadHistory()
  }
}

function applyLine(line: string, assistant: UiChatMessage) {
  const trimmed = line.trim()
  if (!trimmed) return
  let event: any
  try {
    event = JSON.parse(trimmed)
  } catch {
    return
  }
  if (event.type === 'delta') assistant.content += event.text
  else if (event.type === 'tool') assistant.tools.push(event.label as string)
  else if (event.type === 'result') {
    // Final text is authoritative — replace the streamed accumulation, don't append.
    if (event.text) assistant.content = event.text
  } else if (event.type === 'error') assistant.content += `\n\n⚠️ ${event.message}`
}

async function send(text: string) {
  if (busy.value || !text.trim()) return
  messages.value.push({ role: 'user', content: text, tools: [], streaming: false })
  messages.value.push({ role: 'assistant', content: '', tools: [], streaming: true })
  // Mutate through the reactive proxy Vue stored in the array — NOT the raw literal.
  // Writing to the raw object would change data without firing reactivity, so the
  // streamed reply would never re-render.
  const assistant = messages.value[messages.value.length - 1]
  busy.value = true
  controller = new AbortController()

  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text }),
      signal: controller.signal,
    })

    if (!res.ok || !res.body) {
      assistant.content +=
        res.status === 409
          ? '⚠️ Already working on something — one message at a time.'
          : '⚠️ Request failed.'
      return
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl = buffer.indexOf('\n')
      while (nl >= 0) {
        applyLine(buffer.slice(0, nl), assistant)
        buffer = buffer.slice(nl + 1)
        nl = buffer.indexOf('\n')
      }
    }
    if (buffer.trim()) applyLine(buffer, assistant)
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      if (!assistant.content) assistant.content = '_(stopped)_'
    } else {
      assistant.content += `\n\n⚠️ ${(error as Error).message}`
    }
  } finally {
    assistant.streaming = false
    busy.value = false
    controller = null
  }
}

function stop() {
  controller?.abort()
}

async function newChat() {
  if (busy.value) return
  try {
    await fetch('/api/chat/reset', { method: 'POST' })
  } catch {
    // ignore — local reset still happens below
  }
  messages.value = []
}

export function useChat() {
  return { open, busy, messages, toggle, send, stop, newChat, loadHistory }
}
