# Claude Chat Assistant Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a floating chat bubble to the Matinee web app that lets Shaun talk to Claude, which manages his Plex library (via the global media-library skill) — streaming Claude's text and tool activity live, with one persistent conversation thread.

**Architecture:** The Matinee "backend" is the Vite plugin middleware in `vite.config.ts` that handles `/api/*`. We add three `/api/chat*` routes there, delegating to a focused `server/` module that spawns headless `claude -p --output-format stream-json`, parses the event stream, and streams simplified NDJSON events back to the browser. Conversation continuity uses a self-assigned `--session-id` UUID + `--resume`. The frontend is a module-singleton `useChat` composable plus three Vue components mounted at the app root.

**Tech Stack:** Vue 3 + Vite + TypeScript (ESM), Node `child_process`, the `claude` CLI, `marked` for markdown, `node:test` (+ `--experimental-strip-types`) for unit tests.

---

## File Structure

**New files:**
| File | Responsibility |
|---|---|
| `server/chat.parser.ts` | Pure: map one Claude stream-json line → simplified UI events. |
| `server/chat.parser.test.ts` | `node:test` unit tests for the parser. |
| `server/chat.state.ts` | Pure-ish: load/save/create the persisted thread state file. |
| `server/chat.state.test.ts` | `node:test` unit tests for state round-trip. |
| `server/chat.ts` | `buildClaudeArgs` (pure, tested) + the 3 route handlers: spawn, stream, persist, concurrency, cancellation. |
| `server/chat.args.test.ts` | `node:test` unit tests for `buildClaudeArgs`. |
| `src/utils/markdown.ts` | `renderMarkdown(text)` — marked configured to drop raw HTML. |
| `src/composables/useChat.ts` | Module-singleton chat store: state + fetch-stream networking. |
| `src/components/ChatMessage.vue` | Renders one message (markdown for assistant, tool chips). |
| `src/components/ChatPanel.vue` | Floating conversation surface: header, list, composer. |
| `src/components/ChatBubble.vue` | Bottom-right floating toggle button. |

**Modified files:**
| File | Change |
|---|---|
| `package.json` | Add `marked` dependency + `test` script. |
| `tsconfig.node.json` | Add `server/**/*.ts` to `include`. |
| `vite.config.ts` | Import chat handlers; route `/api/chat`, `/api/chat/history`, `/api/chat/reset`. |
| `src/App.vue` | Import + mount `<ChatBubble>` and `<ChatPanel>` at the root. |

**Shared types (defined in `server/chat.parser.ts`, referenced throughout the backend):**

```ts
export type UiEvent =
  | { type: 'delta'; text: string }
  | { type: 'tool'; name: string; summary: string; label: string }
  | { type: 'result'; text: string; costUsd: number; durationMs: number; isError: boolean }
  | { type: 'error'; message: string }
```

---

## Task 1: Project setup (config, test script, dependency)

**Files:**
- Modify: `tsconfig.node.json` (include)
- Modify: `package.json` (scripts + dependency)

- [ ] **Step 1: Add `server/**/*.ts` to the node tsconfig include**

In `tsconfig.node.json`, change the last line:

```json
  "include": ["vite.config.ts", "server/**/*.ts"]
```

- [ ] **Step 2: Add the `test` script to `package.json`**

In the `"scripts"` block, add a `test` entry:

```json
  "scripts": {
    "dev": "vite",
    "build": "vue-tsc -b && vite build",
    "preview": "vite preview",
    "test": "node --experimental-strip-types --test server/*.test.ts"
  },
```

- [ ] **Step 3: Install `marked`**

Run: `npm install marked`
Expected: `marked` appears under `"dependencies"` in `package.json`; `package-lock.json` updates.

- [ ] **Step 4: Commit**

```bash
git add tsconfig.node.json package.json package-lock.json
git commit -m "chore: add chat assistant build config, test script, and marked"
```

---

## Task 2: Stream-json parser (`server/chat.parser.ts`)

Pure function mapping one line of Claude's stream-json output to zero or more `UiEvent`s. This is the one piece with real branching logic, so it's test-driven with captured real event shapes.

**Files:**
- Create: `server/chat.parser.ts`
- Test: `server/chat.parser.test.ts`

- [ ] **Step 1: Write the failing test**

Create `server/chat.parser.test.ts`:

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseStreamLine } from './chat.parser.ts'

const textDelta =
  '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hello"}},"session_id":"x"}'
const thinkingDelta =
  '{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hmm"}},"session_id":"x"}'
const init = '{"type":"system","subtype":"init","session_id":"x"}'
const hook = '{"type":"system","subtype":"hook_started","hook_name":"SessionStart:startup"}'
const toolUse =
  '{"type":"assistant","message":{"id":"msg_1","role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"Bash","input":{"command":"ssh -T shaunandrews@media.local \'echo ok\'","description":"Test SSH"}}]},"session_id":"x"}'
const result =
  '{"type":"result","subtype":"success","is_error":false,"duration_ms":9607,"result":"hello there","session_id":"x","total_cost_usd":0.077}'

test('text_delta becomes a delta event', () => {
  assert.deepEqual(parseStreamLine(textDelta), [{ type: 'delta', text: 'hello' }])
})

test('thinking_delta is ignored', () => {
  assert.deepEqual(parseStreamLine(thinkingDelta), [])
})

test('init and hook events are ignored', () => {
  assert.deepEqual(parseStreamLine(init), [])
  assert.deepEqual(parseStreamLine(hook), [])
})

test('tool_use becomes a tool event with a label', () => {
  assert.deepEqual(parseStreamLine(toolUse), [
    {
      type: 'tool',
      name: 'Bash',
      summary: "ssh -T shaunandrews@media.local 'echo ok'",
      label: "Bash: ssh -T shaunandrews@media.local 'echo ok'",
    },
  ])
})

test('result becomes a result event', () => {
  assert.deepEqual(parseStreamLine(result), [
    { type: 'result', text: 'hello there', costUsd: 0.077, durationMs: 9607, isError: false },
  ])
})

test('blank and malformed lines yield nothing', () => {
  assert.deepEqual(parseStreamLine(''), [])
  assert.deepEqual(parseStreamLine('not json'), [])
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — cannot find module `./chat.parser.ts` / `parseStreamLine` is not defined.

- [ ] **Step 3: Write the implementation**

Create `server/chat.parser.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — all parser tests green.

- [ ] **Step 5: Commit**

```bash
git add server/chat.parser.ts server/chat.parser.test.ts
git commit -m "feat: add Claude stream-json parser for chat assistant"
```

---

## Task 3: Thread state persistence (`server/chat.state.ts`)

Read/write the display-only thread state at `logs/matinee-chat.json`. Path is a parameter so tests use a temp file.

**Files:**
- Create: `server/chat.state.ts`
- Test: `server/chat.state.test.ts`

- [ ] **Step 1: Write the failing test**

Create `server/chat.state.test.ts`:

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createState, loadState, saveState } from './chat.state.ts'

function tempPath(): string {
  return join(tmpdir(), `matinee-chat-test-${process.pid}-${Math.random().toString(36).slice(2)}.json`)
}

test('createState yields a uuid and no messages', () => {
  const state = createState()
  assert.equal(typeof state.sessionId, 'string')
  assert.ok(state.sessionId.length >= 16)
  assert.deepEqual(state.messages, [])
})

test('loadState on a missing file returns a fresh empty thread', async () => {
  const state = await loadState(join(tmpdir(), 'matinee-chat-does-not-exist.json'))
  assert.equal(typeof state.sessionId, 'string')
  assert.deepEqual(state.messages, [])
})

test('saveState then loadState round-trips messages', async () => {
  const path = tempPath()
  try {
    const state = createState()
    state.messages.push({ role: 'user', content: 'hi', ts: '2026-06-02T00:00:00.000Z' })
    state.messages.push({ role: 'assistant', content: 'hello', tools: ['Bash: echo ok'], ts: '2026-06-02T00:00:01.000Z' })
    await saveState(path, state)

    const loaded = await loadState(path)
    assert.equal(loaded.sessionId, state.sessionId)
    assert.equal(loaded.messages.length, 2)
    assert.equal(loaded.messages[1].tools?.[0], 'Bash: echo ok')
  } finally {
    await rm(path, { force: true })
  }
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — cannot find module `./chat.state.ts`.

- [ ] **Step 3: Write the implementation**

Create `server/chat.state.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — parser + state tests all green.

- [ ] **Step 5: Commit**

```bash
git add server/chat.state.ts server/chat.state.test.ts
git commit -m "feat: add chat thread state persistence"
```

---

## Task 4: Claude argument builder (`server/chat.ts`)

Start `server/chat.ts` with just the pure `buildClaudeArgs` function and the persona constant, test-driven. The route handlers are added in Task 5.

**Files:**
- Create: `server/chat.ts`
- Test: `server/chat.args.test.ts`

- [ ] **Step 1: Write the failing test**

Create `server/chat.args.test.ts`:

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildClaudeArgs } from './chat.ts'

const base = { message: 'what did I download?', sessionId: '11111111-1111-1111-1111-111111111111', persona: 'PERSONA' }

test('first turn uses --session-id', () => {
  const args = buildClaudeArgs({ ...base, isFirstTurn: true })
  assert.ok(args.includes('-p'))
  assert.ok(args.includes('what did I download?'))
  assert.ok(args.includes('--session-id'))
  assert.equal(args[args.indexOf('--session-id') + 1], base.sessionId)
  assert.ok(!args.includes('--resume'))
  assert.equal(args[args.indexOf('--output-format') + 1], 'stream-json')
  assert.ok(args.includes('--include-partial-messages'))
  assert.ok(args.includes('--verbose'))
  assert.equal(args[args.indexOf('--permission-mode') + 1], 'bypassPermissions')
  assert.equal(args[args.indexOf('--append-system-prompt') + 1], 'PERSONA')
})

test('later turns use --resume instead of --session-id', () => {
  const args = buildClaudeArgs({ ...base, isFirstTurn: false })
  assert.ok(args.includes('--resume'))
  assert.equal(args[args.indexOf('--resume') + 1], base.sessionId)
  assert.ok(!args.includes('--session-id'))
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — cannot find module `./chat.ts` / `buildClaudeArgs` not defined.

- [ ] **Step 3: Write the minimal implementation**

Create `server/chat.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — all unit tests green.

- [ ] **Step 5: Commit**

```bash
git add server/chat.ts server/chat.args.test.ts
git commit -m "feat: add Claude CLI argument builder for chat"
```

---

## Task 5: Chat route handlers (spawn, stream, persist, cancel)

Expand `server/chat.ts` with the three HTTP handlers. No unit test (it spawns a real subprocess); verified by `npm run build` here and by the curl/browser smoke test after wiring in Task 6.

**Files:**
- Modify: `server/chat.ts` (append handlers + helpers)

- [ ] **Step 1: Add imports at the top of `server/chat.ts`**

Insert these above the existing `MEDIA_ASSISTANT_PERSONA` constant:

```ts
import { spawn } from 'node:child_process'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import path from 'node:path'
import { parseStreamLine } from './chat.parser.ts'
import { createState, loadState, saveState, type ChatState } from './chat.state.ts'

const STATE_FILE = path.join(process.cwd(), 'logs', 'matinee-chat.json')
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude'

let busy = false
```

- [ ] **Step 2: Append the handlers and helpers to the end of `server/chat.ts`**

```ts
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

  // Guard the awaited load so a throw can't wedge the busy lock. (A failed spawn
  // is handled later by child.on('error'), which clears busy via finalize.)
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

    // Write the error while the response is still open, then close the gate.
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
```

- [ ] **Step 3: Type-check the backend**

Run: `npm run build`
Expected: PASS (or fails only on the not-yet-created frontend files — at this point no frontend files were touched, so it should pass clean). If it reports unused-symbol or type errors in `server/`, fix them before continuing.

- [ ] **Step 4: Commit**

```bash
git add server/chat.ts
git commit -m "feat: add chat route handlers with streaming, persistence, and cancel"
```

---

## Task 6: Wire chat routes into the Vite middleware

**Files:**
- Modify: `vite.config.ts` (import + route)

- [ ] **Step 1: Import the handlers**

At the top of `vite.config.ts`, after the existing `import vue from '@vitejs/plugin-vue'` line, add:

```ts
import { handleChat, handleChatHistory, handleChatReset } from './server/chat.ts'
```

- [ ] **Step 2: Add the routes inside `handleApiRequest`**

In `vite.config.ts`, in the `handleApiRequest` function, add these three blocks immediately before the final `sendJson(response, 404, { error: 'Unknown API helper route.' })` line:

```ts
  if (url.pathname === '/api/chat') {
    await handleChat(request, response)
    return
  }

  if (url.pathname === '/api/chat/history') {
    await handleChatHistory(request, response)
    return
  }

  if (url.pathname === '/api/chat/reset') {
    await handleChatReset(request, response)
    return
  }
```

- [ ] **Step 3: Type-check**

Run: `npm run build`
Expected: PASS clean (backend complete; frontend untouched still).

- [ ] **Step 4: Smoke-test the endpoint (only if the dev server is already running)**

> Per `AGENTS.md`, do not start the dev server yourself. If Shaun already has `npm run dev` running, test against it; otherwise skip to the commit and rely on the browser test in Task 12.

Run (against the running dev server port, e.g. 5173):

```bash
curl -N -s -X POST http://localhost:5173/api/chat \
  -H 'Content-Type: application/json' \
  -d '{"message":"Reply with exactly: pong"}'
```

Expected: a stream of NDJSON lines ending with a `{"type":"result","text":"pong",...}` line. Then:

```bash
curl -s http://localhost:5173/api/chat/history
```

Expected: JSON `{"sessionId":"…","messages":[{"role":"user",…},{"role":"assistant",…}]}`.

- [ ] **Step 5: Commit**

```bash
git add vite.config.ts
git commit -m "feat: route /api/chat* to the chat handlers"
```

---

## Task 7: Markdown renderer (`src/utils/markdown.ts`)

**Files:**
- Create: `src/utils/markdown.ts`

- [ ] **Step 1: Write the implementation**

Create `src/utils/markdown.ts`:

```ts
import { marked } from 'marked'

// Drop any raw HTML tokens so web-search snippets can't inject markup;
// keep normal markdown formatting and single-newline line breaks.
marked.use({ breaks: true, renderer: { html: () => '' } })

// Neutralize dangerous URL schemes markdown link/image syntax can still emit
// (e.g. `[x](javascript:…)`), since the result is rendered via v-html.
function sanitizeUrls(html: string): string {
  return html.replace(/(href|src)="\s*(?:javascript|data|vbscript):[^"]*"/gi, '$1="#"')
}

export function renderMarkdown(text: string): string {
  return sanitizeUrls(marked.parse(text) as string)
}
```

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: PASS (the util is imported nowhere yet, but must type-check).

- [ ] **Step 3: Commit**

```bash
git add src/utils/markdown.ts
git commit -m "feat: add markdown renderer for chat messages"
```

---

## Task 8: Chat store composable (`src/composables/useChat.ts`)

Module-singleton store so `ChatBubble` and `ChatPanel` share one conversation without prop drilling.

**Files:**
- Create: `src/composables/useChat.ts`

- [ ] **Step 1: Write the implementation**

Create `src/composables/useChat.ts`:

```ts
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
    if (event.text) assistant.content = event.text
  } else if (event.type === 'error') assistant.content += `\n\n⚠️ ${event.message}`
}

async function send(text: string) {
  if (busy.value || !text.trim()) return
  messages.value.push({ role: 'user', content: text, tools: [], streaming: false })
  messages.value.push({ role: 'assistant', content: '', tools: [], streaming: true })
  // Mutate through the reactive proxy Vue stored in the array — NOT a raw literal.
  // Writing to a raw object would change data without firing reactivity, so the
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
```

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/composables/useChat.ts
git commit -m "feat: add useChat store with streaming fetch client"
```

---

## Task 9: Message component (`src/components/ChatMessage.vue`)

**Files:**
- Create: `src/components/ChatMessage.vue`

- [ ] **Step 1: Write the component**

Create `src/components/ChatMessage.vue`:

```vue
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
```

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/components/ChatMessage.vue
git commit -m "feat: add ChatMessage component"
```

---

## Task 10: Panel component (`src/components/ChatPanel.vue`)

**Files:**
- Create: `src/components/ChatPanel.vue`

- [ ] **Step 1: Write the component**

Create `src/components/ChatPanel.vue`:

```vue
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
```

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/components/ChatPanel.vue
git commit -m "feat: add ChatPanel component"
```

---

## Task 11: Bubble component (`src/components/ChatBubble.vue`)

**Files:**
- Create: `src/components/ChatBubble.vue`

- [ ] **Step 1: Write the component**

Create `src/components/ChatBubble.vue`:

```vue
<script setup lang="ts">
import Icon from './Icon.vue'
import { useChat } from '../composables/useChat'

const { open, toggle } = useChat()
</script>

<template>
  <button
    class="chat-fab"
    :class="{ open }"
    @click="toggle()"
    :aria-label="open ? 'Close assistant' : 'Open assistant'"
  >
    <Icon :name="open ? 'x-lg' : 'chat-dots-fill'" />
  </button>
</template>

<style scoped>
.chat-fab {
  position: fixed;
  right: var(--space-l);
  bottom: var(--space-l);
  z-index: 1001;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border: 1px solid var(--color-chrome-border);
  border-radius: var(--radius-full);
  background: var(--color-chrome-bg);
  color: inherit;
  font-size: var(--font-size-lg);
  cursor: pointer;
  box-shadow: 0 6px 20px rgb(0 0 0 / 25%);
}

.chat-fab:hover {
  background: var(--color-chrome-hover);
}
</style>
```

- [ ] **Step 2: Type-check**

Run: `npm run build`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/components/ChatBubble.vue
git commit -m "feat: add ChatBubble toggle button"
```

---

## Task 12: Mount in `App.vue` + full verification

**Files:**
- Modify: `src/App.vue`

- [ ] **Step 1: Import the components**

In `src/App.vue`, after the line `import LibraryView from './components/LibraryView.vue'` (around line 26), add:

```ts
import ChatBubble from './components/ChatBubble.vue'
import ChatPanel from './components/ChatPanel.vue'
```

- [ ] **Step 2: Mount the components at the root**

In `src/App.vue`, immediately before the closing `</template>` tag (the template uses Vue's multi-root fragment, so these become additional root siblings), add:

```vue
  <ChatBubble />
  <ChatPanel />
```

- [ ] **Step 3: Full type-check + build**

Run: `npm run build`
Expected: PASS — `vue-tsc -b` clean and `vite build` succeeds.

- [ ] **Step 4: Run the unit tests once more**

Run: `npm test`
Expected: PASS — parser, state, and args tests all green.

- [ ] **Step 5: Manual browser smoke test**

> Tell Shaun the feature is ready for review and walk through this checklist (he does the visual testing). Requires the dev server running.

- Chat bubble appears bottom-right; clicking opens the panel; icon flips to ✕.
- Empty state shows the greeting + example chips; clicking a chip fills the composer.
- Send "What movies do I have?" → assistant text streams in live; a tool chip (e.g. `Bash: …`) appears while it works.
- Reply renders as markdown (lists/bold formatted).
- Reload the page, reopen the panel → the prior conversation is still there.
- Send a long request, click **Stop** → streaming halts.
- Click **New chat** → panel clears; a follow-up starts a fresh thread.

- [ ] **Step 6: Commit**

```bash
git add src/App.vue
git commit -m "feat: mount Claude chat assistant in the app shell"
```

---

## Verification summary

- **Unit tests** (`npm test`): parser line→event mapping, state round-trip, CLI arg building.
- **Build** (`npm run build`): `vue-tsc -b` type-checks `server/`, `src/`, and `vite.config.ts`; `vite build` bundles the app.
- **Manual** (browser): the Task 12 checklist.

## Notes for the implementer

- The `claude` binary is resolved from `PATH` (real path `/Users/shaun/.local/bin/claude`). If the dev server's environment lacks it, set `CLAUDE_BIN=/Users/shaun/.local/bin/claude` before `npm run dev`.
- Each turn spawns Claude from the **home directory** so it loads the global `~/.claude/CLAUDE.md` and the global media-library skill but not Matinee's `AGENTS.md`.
- Permissions are bypassed (`--permission-mode bypassPermissions`) so the agent can SSH/curl without prompts. If a future Claude build rejects that in `-p`, fall back to adding `--dangerously-skip-permissions` in `buildClaudeArgs`.
- This endpoint runs a full-access agent; it's acceptable only because Matinee is localhost-only. Don't expose the dev/preview server beyond the local machine.
