import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export type ChatRole = 'user' | 'assistant'

export type ChatMessage = {
  role: ChatRole
  content: string
  tools?: string[]
  ts: string
}

export type ChatState = {
  sessionId: string
  messages: ChatMessage[]
}

export function createState(): ChatState {
  return { sessionId: randomUUID(), messages: [] }
}

export async function loadState(filePath: string): Promise<ChatState> {
  try {
    const raw = await readFile(filePath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<ChatState>
    if (typeof parsed.sessionId === 'string' && Array.isArray(parsed.messages)) {
      return { sessionId: parsed.sessionId, messages: parsed.messages as ChatMessage[] }
    }
  } catch {
    // Missing or corrupt — fall through to a fresh thread.
  }
  return createState()
}

export async function saveState(filePath: string, state: ChatState): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, JSON.stringify(state, null, 2))
}
