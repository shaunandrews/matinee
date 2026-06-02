import { spawn } from 'node:child_process'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import path from 'node:path'
import { parseStreamLine } from './chat.parser.ts'
import { createState, loadState, saveState, type ChatState } from './chat.state.ts'

const STATE_FILE = path.join(process.cwd(), 'logs', 'matinee-chat.json')
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude'

let busy = false

export const MEDIA_ASSISTANT_PERSONA = [
  'You are the media assistant built into Matinee, Shaun\'s Plex web app.',
  'Help him manage his home media library — movies, TV, Plex, Transmission downloads —',
  'using the media-library skill. You\'re in a small chat panel, so be concise and',
  'conversational, not terminal-verbose. You have full permissions; take actions when',
  'asked and briefly confirm what you did.',
].join(' ')

export function buildClaudeArgs(opts: {
  message: string
  sessionId: string
  isFirstTurn: boolean
  persona: string
}): string[] {
  const args = [
    '-p',
    opts.message,
    '--output-format',
    'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--permission-mode',
    'bypassPermissions',
    '--append-system-prompt',
    opts.persona,
  ]
  if (opts.isFirstTurn) {
    args.push('--session-id', opts.sessionId)
  } else {
    args.push('--resume', opts.sessionId)
  }
  return args
}

export async function handleChatHistory(_request: IncomingMessage, response: ServerResponse) {
  const state = await loadState(STATE_FILE)
  sendJson(response, 200, { sessionId: state.sessionId, messages: state.messages })
}

export async function handleChatReset(_request: IncomingMessage, response: ServerResponse) {
  const state = createState()
  await saveState(STATE_FILE, state)
  sendJson(response, 200, { sessionId: state.sessionId })
}

export async function handleChat(request: IncomingMessage, response: ServerResponse) {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'Use POST.' })
    return
  }

  if (busy) {
    sendJson(response, 409, { error: 'A turn is already in progress.' })
    return
  }

  const body = await readJsonBody(request)
  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (!message) {
    sendJson(response, 400, { error: 'Missing message.' })
    return
  }

  busy = true

  // Any throw between here and wiring the child's event handlers would wedge the
  // busy lock until restart, so guard the one awaited call. (A failed spawn is
  // handled later by child.on('error'), which clears busy via finalize.)
  let state: ChatState
  try {
    state = await loadState(STATE_FILE)
  } catch (error) {
    busy = false
    sendJson(response, 500, { error: error instanceof Error ? error.message : 'Could not load chat state.' })
    return
  }
  const isFirstTurn = state.messages.length === 0

  response.statusCode = 200
  response.setHeader('Content-Type', 'application/x-ndjson')
  response.setHeader('Cache-Control', 'no-cache')
  response.flushHeaders?.()

  const child = spawn(
    CLAUDE_BIN,
    buildClaudeArgs({ message, sessionId: state.sessionId, isFirstTurn, persona: MEDIA_ASSISTANT_PERSONA }),
    { cwd: homedir(), env: process.env, stdio: ['ignore', 'pipe', 'pipe'] },
  )

  let finished = false
  let buffer = ''
  let streamedText = ''
  let finalText = ''
  let sawResult = false
  const toolLabels: string[] = []
  let stderrTail = ''

  const writeEvent = (event: object) => {
    if (!finished) response.write(`${JSON.stringify(event)}\n`)
  }

  const consume = (line: string) => {
    for (const event of parseStreamLine(line)) {
      if (event.type === 'delta') streamedText += event.text
      else if (event.type === 'tool') toolLabels.push(event.label)
      else if (event.type === 'result') {
        sawResult = true
        finalText = event.text
      }
      writeEvent(event)
    }
  }

  const finalize = async (errorMessage?: string) => {
    if (finished) return

    // Write the error while the response is still open, then close the gate so
    // late stdout chunks can't append after we've ended the turn.
    if (errorMessage) writeEvent({ type: 'error', message: errorMessage })
    finished = true

    const content = finalText || streamedText
    if (content || toolLabels.length) {
      state.messages.push({ role: 'user', content: message, ts: new Date().toISOString() })
      state.messages.push({
        role: 'assistant',
        content: content || '_(no response)_',
        tools: toolLabels.length ? toolLabels : undefined,
        ts: new Date().toISOString(),
      })
      await persist(state)
    }

    busy = false
    response.end()
  }

  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk: string) => {
    buffer += chunk
    let nl = buffer.indexOf('\n')
    while (nl >= 0) {
      consume(buffer.slice(0, nl))
      buffer = buffer.slice(nl + 1)
      nl = buffer.indexOf('\n')
    }
  })

  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk: string) => {
    stderrTail = `${stderrTail}${chunk}`.slice(-500)
  })

  child.on('error', (error: Error) => {
    void finalize(`Could not start Claude: ${error.message}`)
  })

  child.on('close', (code: number | null) => {
    if (buffer.trim()) consume(buffer)
    if (!sawResult && code !== 0) {
      void finalize(stderrTail.trim() || `Claude exited with code ${code ?? 'unknown'}.`)
    } else {
      void finalize()
    }
  })

  request.on('close', () => {
    if (!finished && child.exitCode === null) child.kill('SIGTERM')
  })
}

async function persist(state: ChatState) {
  try {
    await saveState(STATE_FILE, state)
  } catch {
    // Best-effort; display history is non-critical.
  }
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  let body = ''
  for await (const chunk of request) {
    body += chunk
    if (body.length > 100000) throw new Error('Request body too large.')
  }
  return body ? (JSON.parse(body) as Record<string, unknown>) : {}
}

function sendJson(response: ServerResponse, statusCode: number, payload: object) {
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify(payload))
}
