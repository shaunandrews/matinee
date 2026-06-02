export type UiEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string; summary: string; label: string }
  | { type: 'result'; text: string; costUsd: number; durationMs: number; isError: boolean }
  | { type: 'error'; message: string }

export function parseStreamLine(line: string): UiEvent[] {
  const trimmed = line.trim()
  if (!trimmed) return []

  let obj: any
  try {
    obj = JSON.parse(trimmed)
  } catch {
    return []
  }

  // Live assistant text, token by token.
  if (
    obj.type === 'stream_event' &&
    obj.event?.type === 'content_block_delta' &&
    obj.event.delta?.type === 'text_delta' &&
    typeof obj.event.delta.text === 'string'
  ) {
    return [{ type: 'delta', text: obj.event.delta.text }]
  }

  // Tool invocations arrive on the consolidated assistant message (full input).
  // Only tool_use blocks are surfaced here; assistant text arrives via stream_event lines.
  if (obj.type === 'assistant' && Array.isArray(obj.message?.content)) {
    const events: UiEvent[] = []
    for (const block of obj.message.content) {
      if (block?.type === 'tool_use' && typeof block.name === 'string') {
        const summary = summarizeTool(block.input)
        const label = summary && summary !== block.name ? `${block.name}: ${summary}` : block.name
        events.push({ type: 'tool', name: block.name, summary, label })
      }
    }
    return events
  }

  // Terminal event for the whole turn.
  if (obj.type === 'result') {
    return [
      {
        type: 'result',
        text: typeof obj.result === 'string' ? obj.result : '',
        costUsd: typeof obj.total_cost_usd === 'number' ? obj.total_cost_usd : 0,
        durationMs: typeof obj.duration_ms === 'number' ? obj.duration_ms : 0,
        isError: obj.is_error === true,
      },
    ]
  }

  return []
}

function summarizeTool(input: unknown): string {
  if (input && typeof input === 'object') {
    const obj = input as Record<string, unknown>
    const candidate =
      pickString(obj.command) ||
      pickString(obj.description) ||
      pickString(obj.query) ||
      pickString(obj.prompt) ||
      pickString(obj.file_path) ||
      pickString(obj.path) ||
      ''
    if (candidate) return truncate(candidate.replace(/\s+/g, ' ').trim(), 120)
  }
  return ''
}

function pickString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}
