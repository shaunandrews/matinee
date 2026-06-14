import { test } from 'node:test'
import assert from 'node:assert/strict'
import { authorizeChatRequest, buildClaudeArgs, DESTRUCTIVE_DENY } from './chat.ts'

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

test('loads no MCP servers (strict + empty config)', () => {
  const args = buildClaudeArgs({ ...base, isFirstTurn: true })
  assert.ok(args.includes('--strict-mcp-config'))
  assert.equal(args[args.indexOf('--mcp-config') + 1], '{"mcpServers":{}}')
})

test('hard-blocks catastrophic local commands via --disallowedTools', () => {
  const args = buildClaudeArgs({ ...base, isFirstTurn: true })
  const start = args.indexOf('--disallowedTools')
  assert.ok(start >= 0)
  // Every deny pattern must appear before the next flag.
  for (const pattern of DESTRUCTIVE_DENY) assert.ok(args.includes(pattern), `missing ${pattern}`)
  assert.ok(DESTRUCTIVE_DENY.includes('Bash(rm:*)'))
  assert.ok(DESTRUCTIVE_DENY.includes('Bash(sudo:*)'))
  // Re-launching an unrestricted agent is blocked.
  assert.ok(DESTRUCTIVE_DENY.includes('Bash(claude:*)'))
})

test('authorize: allows same-origin request with no token configured', () => {
  assert.equal(authorizeChatRequest({ origin: 'http://media.local:3111', host: 'media.local:3111' }, ''), null)
})

test('authorize: allows request with no Origin header (non-browser / same-origin GET)', () => {
  assert.equal(authorizeChatRequest({ host: 'media.local:3111' }, ''), null)
})

test('authorize: refuses cross-origin POST', () => {
  const result = authorizeChatRequest({ origin: 'http://evil.example', host: 'media.local:3111' }, '')
  assert.equal(result?.status, 403)
})

test('authorize: rejects bad Origin header', () => {
  const result = authorizeChatRequest({ origin: 'not a url', host: 'media.local:3111' }, '')
  assert.equal(result?.status, 403)
})

test('authorize: requires a matching token when configured', () => {
  const host = 'media.local:3111'
  assert.equal(authorizeChatRequest({ host, token: 'secret' }, 'secret'), null)
  assert.equal(authorizeChatRequest({ host, token: 'wrong' }, 'secret')?.status, 401)
  assert.equal(authorizeChatRequest({ host }, 'secret')?.status, 401)
})
