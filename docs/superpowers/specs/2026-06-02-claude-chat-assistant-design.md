# Claude Chat Assistant — Design

**Date:** 2026-06-02
**Status:** Approved, planning

## Goal

Add a floating chat assistant to the Matinee web app so Shaun can talk to Claude
about his Plex library from the browser — and have Claude actually *do* things:
search for torrents, add downloads, query Plex, trigger scans. Claude already
knows how via the global **media-library** skill. Matinee always runs locally on
this machine, so the app drives the local `claude` CLI directly — no API keys.

A chat bubble in the corner opens a floating conversation. One ongoing thread
that persists across reloads. Claude's work streams in live, including the tools
it runs.

## Decisions (from brainstorming)

- **Autonomy:** Full agent. Claude runs the media-library skill end-to-end with
  permissions bypassed; it executes (SSH, torrent-add, Plex scans) without
  prompting.
- **History:** One ongoing thread that persists across reloads and restarts.
  A "New chat" button resets it. No multi-thread list.
- **Streaming:** Live assistant text *and* tool activity, streamed as it happens.
- **Invocation:** Headless `claude -p` per turn, continuity via `--resume`
  (Approach A — no long-lived interactive process).

## Architecture

No new server. The Matinee "backend" is the existing Vite plugin middleware in
`vite.config.ts` that handles `/api/*`. We add chat routes there, but extract the
logic into a focused `server/` module so the 340-line Plex middleware stays clean.

```
[ChatPanel] --POST /api/chat {message}--> [Vite middleware → server/chat.ts]
                                                  |
                                          spawn `claude -p "<message>"`
                                            --output-format stream-json
                                            --include-partial-messages --verbose
                                            --session-id <uuid>   (first turn)
                                            --resume <uuid>       (later turns)
                                            --permission-mode bypassPermissions
                                            --append-system-prompt "<persona>"
                                            cwd = os.homedir()
                                                  |
        <--streamed NDJSON events--    stdout: newline-delimited stream-json
                                                  |
[panel renders deltas + tool chips]    on exit: append turn to state file
```

### Why this invocation

- `--session-id <uuid>` on the first turn lets us **choose the thread ID up front**
  and persist it, so we never have to parse it back out. `--resume <uuid>` on every
  later turn — Claude Code owns the real transcript, so history is free and
  restart-proof.
- `--include-partial-messages` + `--output-format stream-json` gives token-level
  text deltas plus discrete tool-use / tool-result / result events.
- `--permission-mode bypassPermissions` is passed **explicitly** — the user's
  shell alias (`claude` → `--dangerously-skip-permissions`) does not apply to a
  binary spawned via `child_process`.
- **cwd = home directory** so the assistant loads the global `~/.claude/CLAUDE.md`
  ("About Shaun") and the global media-library skill, but *not* Matinee's
  dev-focused `AGENTS.md`. The media-library skill is global and resolves from any
  cwd. cwd must be stable across turns so `--resume` finds the session.

## Backend — `server/`

| File | Responsibility |
|---|---|
| `server/chat.ts` | Route handlers for `/api/chat*`. Spawns Claude, wires stdout → response stream, persists state, handles concurrency + cancellation. |
| `server/chat.parser.ts` | Pure function mapping a Claude stream-json line → a simplified UI event (or `null` to skip). Unit-tested. |
| `server/chat.state.ts` | Read/write the persisted thread state file. |
| `vite.config.ts` | Plugin routes `/api/chat`, `/api/chat/history`, `/api/chat/reset` into `server/chat.ts`. Existing Plex routes unchanged. |

### Routes

| Route | Method | Behavior |
|---|---|---|
| `/api/chat` | POST | Body `{message}`. Spawns Claude for the active thread. Responds `application/x-ndjson`, streaming one JSON event per line until the process exits. Rejects with a busy error if a turn is already in flight. |
| `/api/chat/history` | GET | Returns `{sessionId, messages[]}` from the state file so the panel repaints on load. |
| `/api/chat/reset` | POST | Generates a fresh UUID, clears the message log, returns `{sessionId}`. |

### Streamed event shape (NDJSON, one per line)

`server/chat.parser.ts` maps raw stream-json to these UI events:

- `{type:"delta", text}` — partial assistant text; appended live.
- `{type:"tool", name, summary}` — a tool invocation, e.g. `name:"Bash"`,
  `summary:"torrent-add …"`. Rendered as a collapsible activity chip.
- `{type:"result", text, costUsd, durationMs}` — final assistant text; finalizes
  the bubble.
- `{type:"error", message}` — spawn failure, non-zero exit (with stderr tail),
  or parse failure.

Lines that don't map to a UI event (internal bookkeeping) are skipped. Malformed
JSON lines are logged and skipped, never fatal.

### Session & persistence

- Thread state lives in `logs/matinee-chat.json` (the `logs/` dir is gitignored).
- Shape: `{ sessionId: string, messages: [{ role, content, tools?, ts }] }`.
- Claude Code's own transcript (via `--resume`) is the source of truth for
  conversation *context*; our state file is **display-only**, for repainting the
  panel after a reload.
- The thread UUID is created by `/api/chat/reset` (via `node:crypto`
  `randomUUID()`), or lazily on the first `POST /api/chat` if no state file exists.
- A turn uses `--session-id <uuid>` when the thread has **no recorded turns yet**
  (`messages` is empty — true for a brand-new or just-reset thread); otherwise it
  uses `--resume <uuid>`. Session persistence is left on (default in `-p` mode), so
  `--resume` finds the session on later turns.
- After a turn completes, append the user message and the final assistant `result`
  text (plus a compact list of tool names used) to the state file.

### Concurrency & cancellation

- **One turn at a time.** While a turn streams, a module-level flag marks the
  thread busy; a second `POST /api/chat` returns a busy error immediately. The
  panel also disables input client-side.
- **Cancellation.** If the client aborts the fetch (Stop button, panel closed,
  navigation), the request's `close` event kills the child process (`SIGTERM`),
  clears the busy flag, and persists whatever partial text was produced as the
  assistant turn so history stays consistent.

### Assistant persona (`--append-system-prompt`)

> You are the media assistant built into Matinee, Shaun's Plex web app. Help him
> manage his home media library — movies, TV, Plex, Transmission downloads — using
> the media-library skill. You're in a small chat panel, so be concise and
> conversational, not terminal-verbose. You have full permissions; take actions
> when asked and briefly confirm what you did.

## Frontend — Vue

All new components follow existing patterns: chrome color tokens, spacing/radius
scales, the layout utilities, and `Button.vue` / `Icon.vue`. Visually a sibling to
`NowPlayingPanel.vue`.

| File | Responsibility |
|---|---|
| `src/composables/useChat.ts` | Owns chat state and the network layer: `messages`, `busy`, `open`, `send(text)`, `stop()`, `newChat()`, `loadHistory()`. Streams via `fetch('/api/chat')` + `response.body.getReader()`, parsing NDJSON events. |
| `src/components/ChatBubble.vue` | Floating action button, bottom-right. Chat icon; toggles the panel. |
| `src/components/ChatPanel.vue` | Floating conversation surface (~380px × ~70vh) anchored above the bubble. Header (title · New chat · close), scrolling message list, composer. |
| `src/components/ChatMessage.vue` | One message. User right-aligned; assistant left-aligned with rendered markdown; tool activity as collapsible chips. |
| `src/App.vue` | Render `<ChatBubble>` + `<ChatPanel>` once at app root so the assistant floats above every view. |

### Networking detail

Because the message is sent via **POST**, the native `EventSource` (GET-only)
can't be used. `useChat` calls `fetch('/api/chat')` and reads
`response.body.getReader()`, decoding the stream and splitting on newlines to parse
NDJSON events. On panel mount it `GET`s `/api/chat/history` to repaint the
persisted thread.

### Interaction

- **Composer:** textarea; Enter sends, Shift+Enter inserts a newline; disabled
  while a turn streams.
- **Streaming:** the assistant bubble fills in live as `delta` events arrive; tool
  chips appear on `tool` events; `result` finalizes the bubble.
- **Stop button:** visible while streaming; aborts the fetch, which the backend
  treats as the cancellation signal.
- **Empty state:** short greeting + 2–3 example asks ("What'd I download recently?",
  "Grab the latest episode of *Severance*", "What's on deck in Plex?").
- **New chat:** `POST /api/chat/reset`, clears the panel.

### Markdown rendering

Add `marked` (small, the only new dependency) to render assistant markdown. Raw
HTML passthrough is disabled so web-search snippets can't inject markup. User
messages render as plain text.

## Files

**New:**
`server/chat.ts`, `server/chat.parser.ts`, `server/chat.parser.test.ts`,
`server/chat.state.ts`, `src/composables/useChat.ts`,
`src/components/ChatBubble.vue`, `src/components/ChatPanel.vue`,
`src/components/ChatMessage.vue`

**Edited:**
`vite.config.ts` (route `/api/chat*`), `src/App.vue` (mount the assistant),
`package.json` (add `marked`)

## Error handling & testing

- **Claude not found / spawn error:** emit an `error` event with a friendly
  message; the panel shows it inline.
- **Non-zero exit:** emit `error` with a tail of stderr.
- **Concurrent turn:** busy error, surfaced as a small inline notice.
- **Client disconnect mid-turn:** kill the child, persist partial output.
- **Malformed stream-json line:** logged and skipped, never fatal.
- **Stream-json → UI event mapping** is a pure function in `server/chat.parser.ts`,
  covered by a `node:test` unit test (built-in runner — no new dependency) using
  captured sample lines (text delta, tool_use, tool_result, result, and a
  malformed line).
- **Build verification:** `npm run build` (vue-tsc + vite) per `AGENTS.md`.
- **Visual/interaction testing:** done by Shaun in the browser.

## Security note

The chat endpoint runs Claude with permissions bypassed and full tool access. This
is acceptable because Matinee runs only on Shaun's local machine against a
localhost dev/preview server. The routes are not exposed beyond localhost. No
auth is added (out of scope for a personal local tool).

## Out of scope

Multi-thread history list, auth, remote/hosted access, voice, attachments,
streaming *input* to Claude, and any change to the existing Plex playback features.
