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
