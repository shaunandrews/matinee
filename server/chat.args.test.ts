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
