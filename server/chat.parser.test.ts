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

test('system init event is ignored', () => {
  assert.deepEqual(parseStreamLine(init), [])
})

test('session hook event is ignored', () => {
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

test('tool summary falls back past missing fields to the next available one', () => {
  const noCommand =
    '{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_2","name":"WebSearch","input":{"query":"severance season 2"}}]},"session_id":"x"}'
  assert.deepEqual(parseStreamLine(noCommand), [
    {
      type: 'tool',
      name: 'WebSearch',
      summary: 'severance season 2',
      label: 'WebSearch: severance season 2',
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
