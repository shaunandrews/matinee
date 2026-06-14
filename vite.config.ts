import { execFile } from 'node:child_process'
import dgram from 'node:dgram'
import { appendFile, mkdir } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { Readable } from 'node:stream'
import { promisify } from 'node:util'
import type { Connect } from 'vite'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { handleChat, handleChatHistory, handleChatReset } from './server/chat.ts'

type DiscoveredPlexServer = {
  name: string
  host: string
  port: number
  machineIdentifier?: string
  version?: string
  serverUrl: string
}

const DISCOVERY_PORT = 32414
const SEARCH_MESSAGE = 'M-SEARCH * HTTP/1.0\r\n\r\n'
const LOG_FILE = path.join(process.cwd(), 'logs', 'matinee-plex.log')

// The media server holding the Plex library, and the volume the library lives
// on. `df` over SSH is the only reliable source of true free space — Plex's API
// reports library/media stats, not disk-free.
const MEDIA_SSH_HOST = 'shaunandrews@media.local'
const MEDIA_LIBRARY_PATH = '/Users/shaunandrews/Documents'
const STORAGE_CACHE_MS = 60_000

const execFileAsync = promisify(execFile)

type ServerStorage = {
  total: number
  used: number
  free: number
  percentUsed: number
}

let storageCache: { value: ServerStorage; at: number } | null = null

function plexDevMiddleware(): Connect.NextHandleFunction {
  return (request, response, next) => {
    if (!request.url?.startsWith('/api/')) {
      next()
      return
    }

    handleApiRequest(request, response).catch((error: unknown) => {
      sendJson(response, 500, {
        error: error instanceof Error ? error.message : 'Unexpected Plex API helper error.',
      })
    })
  }
}

async function handleApiRequest(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? '/', 'http://localhost')

  if (url.pathname === '/api/discover-plex') {
    const timeoutMs = Number(url.searchParams.get('timeoutMs') ?? '3500')
    const servers = await discoverPlexServers(Math.min(Math.max(timeoutMs, 1000), 7000))
    sendJson(response, 200, { servers })
    return
  }

  if (url.pathname === '/api/log') {
    await logClientEvent(request, response)
    return
  }

  if (url.pathname === '/api/plex') {
    await proxyPlexRequest(request, url, response)
    return
  }

  if (url.pathname === '/api/storage') {
    await reportServerStorage(response)
    return
  }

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

  sendJson(response, 404, { error: 'Unknown API helper route.' })
}

async function discoverPlexServers(timeoutMs: number): Promise<DiscoveredPlexServer[]> {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4')
    const servers = new Map<string, DiscoveredPlexServer>()
    let finished = false
    const finish = () => {
      if (finished) {
        return
      }

      finished = true
      socket.close()
      resolve([...servers.values()])
    }

    socket.on('message', (message, remote) => {
      const server = parseGdmResponse(message.toString('utf8'), remote.address)

      if (server) {
        servers.set(`${server.host}:${server.port}`, server)
      }
    })

    socket.on('error', finish)
    socket.bind(0, () => {
      socket.setBroadcast(true)
      for (const address of ['255.255.255.255', '239.0.0.250']) {
        socket.send(SEARCH_MESSAGE, DISCOVERY_PORT, address)
      }
    })

    setTimeout(finish, timeoutMs)
  })
}

function parseGdmResponse(text: string, senderIp: string): DiscoveredPlexServer | null {
  if (!text.includes('200 OK')) {
    return null
  }

  const field = (name: string) => {
    const match = text.match(new RegExp(`^${name}:\\s*(.+)$`, 'im'))
    return match?.[1]?.trim()
  }

  const port = Number(field('Port') ?? '32400') || 32400

  return {
    name: field('Name') ?? 'Plex Media Server',
    host: senderIp,
    port,
    machineIdentifier: field('Resource-Identifier'),
    version: field('Version'),
    serverUrl: `http://${senderIp}:${port}`,
  }
}

async function proxyPlexRequest(request: IncomingMessage, url: URL, response: ServerResponse) {
  const serverUrl = url.searchParams.get('serverUrl')
  const path = url.searchParams.get('path')
  const plexMediaPath = url.searchParams.get('plexPath')

  if (!serverUrl || !path) {
    sendJson(response, 400, { error: 'Missing serverUrl or path.' })
    return
  }

  const target = new URL(path.startsWith('/') ? path : `/${path}`, serverUrl)
  const token = url.searchParams.get('token')?.trim()

  for (const [key, value] of url.searchParams) {
    if (!['serverUrl', 'path', 'token', 'accept', 'plexPath'].includes(key)) {
      target.searchParams.set(key === 'plexMediaPath' ? 'path' : key, value)
    }
  }

  if (plexMediaPath) {
    target.searchParams.set('path', plexMediaPath)
  }

  if (token) {
    target.searchParams.set('X-Plex-Token', token)
  }

  if (!target.searchParams.has('X-Plex-Product')) {
    target.searchParams.set('X-Plex-Product', 'Matinee')
  }

  if (!target.searchParams.has('X-Plex-Client-Identifier')) {
    target.searchParams.set('X-Plex-Client-Identifier', 'matinee-local-vite')
  }

  const headers = new Headers({
    Accept: url.searchParams.get('accept') ?? '*/*',
    'Accept-Encoding': 'identity',
  })

  for (const [key, value] of target.searchParams) {
    if (key.startsWith('X-Plex-')) {
      headers.set(key, value)
    }
  }

  if (request.headers.range) {
    headers.set('Range', request.headers.range)
  }

  const method = request.method === 'HEAD' || request.method === 'DELETE' ? request.method : 'GET'
  const plexResponse = await fetch(target, {
    headers,
    method,
  })

  void writePlaybackLog({
    source: 'proxy',
    level: plexResponse.ok ? 'info' : 'error',
    message: `${plexResponse.status} ${target.pathname}`,
    detail: {
      contentType: plexResponse.headers.get('content-type') ?? '',
      range: request.headers.range ?? '',
      queryKeys: Array.from(target.searchParams.keys()),
    },
  })

  const contentType = plexResponse.headers.get('content-type') ?? ''

  response.statusCode = plexResponse.status
  plexResponse.headers.forEach((value, key) => {
    const header = key.toLowerCase()
    const rewritesBody =
      contentType.includes('mpegurl') ||
      target.pathname.endsWith('.m3u8') ||
      target.pathname.endsWith('.mpd')
    const stripLength =
      header === 'content-length' && (Boolean(plexResponse.headers.get('content-encoding')) || rewritesBody)

    if (!['content-encoding', 'transfer-encoding'].includes(header) && !stripLength) {
      response.setHeader(key, value)
    }
  })

  if (!plexResponse.body) {
    response.end()
    return
  }

  if (!plexResponse.ok) {
    response.end(await plexResponse.text())
    return
  }

  if (contentType.includes('mpegurl') || target.pathname.endsWith('.m3u8')) {
    const playlist = await plexResponse.text()
    response.setHeader('Content-Type', 'application/vnd.apple.mpegurl')
    response.end(rewriteHlsPlaylist(playlist, target, serverUrl, token))
    return
  }

  if (target.pathname.endsWith('.mpd')) {
    const manifest = await plexResponse.text()
    response.setHeader('Content-Type', 'application/dash+xml')
    response.end(rewriteDashManifest(manifest, target, serverUrl, token))
    return
  }

  Readable.fromWeb(plexResponse.body).pipe(response)
}

async function reportServerStorage(response: ServerResponse) {
  if (storageCache && Date.now() - storageCache.at < STORAGE_CACHE_MS) {
    sendJson(response, 200, storageCache.value)
    return
  }

  try {
    const { stdout } = await execFileAsync(
      'ssh',
      ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', MEDIA_SSH_HOST, 'df', '-k', MEDIA_LIBRARY_PATH],
      { timeout: 10_000 },
    )

    const storage = parseDfOutput(stdout)

    if (!storage) {
      sendJson(response, 502, { error: 'Could not parse disk usage from the media server.' })
      return
    }

    storageCache = { value: storage, at: Date.now() }
    sendJson(response, 200, storage)
  } catch (error) {
    sendJson(response, 502, {
      error: error instanceof Error ? error.message : 'Could not reach the media server.',
    })
  }
}

// Parse the data row of `df -k` (1024-byte blocks). Columns:
// Filesystem 1024-blocks Used Available Capacity ... Mounted-on
function parseDfOutput(stdout: string): ServerStorage | null {
  const dataLine = stdout
    .trim()
    .split('\n')
    .find((line, index) => index > 0 && line.trim().length > 0)

  if (!dataLine) {
    return null
  }

  const columns = dataLine.trim().split(/\s+/)
  const blocks = Number(columns[1])
  const used = Number(columns[2])
  const available = Number(columns[3])

  if (!Number.isFinite(blocks) || !Number.isFinite(used) || !Number.isFinite(available)) {
    return null
  }

  const KIB = 1024
  // Derive percent from used vs. (used + available) so it reflects usable space,
  // matching how the Capacity column is computed (macOS reserves some of total).
  const usable = used + available
  const percentUsed = usable > 0 ? Math.round((used / usable) * 100) : 0

  return {
    total: blocks * KIB,
    used: used * KIB,
    free: available * KIB,
    percentUsed,
  }
}

async function logClientEvent(request: IncomingMessage, response: ServerResponse) {
  let body = ''

  for await (const chunk of request) {
    body += chunk

    if (body.length > 20000) {
      sendJson(response, 413, { error: 'Log entry is too large.' })
      return
    }
  }

  try {
    const entry = JSON.parse(body || '{}') as object
    await writePlaybackLog({
      source: 'client',
      ...entry,
    })
    sendJson(response, 204, {})
  } catch (error) {
    sendJson(response, 400, {
      error: error instanceof Error ? error.message : 'Could not parse log entry.',
    })
  }
}

async function writePlaybackLog(entry: object) {
  await mkdir(path.dirname(LOG_FILE), { recursive: true })
  await appendFile(
    LOG_FILE,
    `${JSON.stringify({
      time: new Date().toISOString(),
      ...entry,
    })}\n`,
  )
}

function rewriteDashManifest(manifest: string, target: URL, serverUrl: string, token?: string) {
  return manifest.replace(
    /(initialization|media)="([^"]+)"/g,
    (_match: string, attr: string, value: string) => {
      const resolved = new URL(value, target)
      const query = [
        `serverUrl=${encodeURIComponent(serverUrl)}`,
        `path=${encodeDashTemplateValue(resolved.pathname)}`,
        'accept=*%2F*',
      ]

      if (token) {
        query.push(`token=${encodeURIComponent(token)}`)
      }

      return `${attr}="${xmlEscape(`/api/plex?${query.join('&')}`)}"`
    },
  )
}

function rewriteHlsPlaylist(playlist: string, target: URL, serverUrl: string, token?: string) {
  return playlist
    .split('\n')
    .map((line) => {
      const trimmed = line.trim()

      if (!trimmed) {
        return line
      }

      if (trimmed.startsWith('#')) {
        const withCodecs =
          trimmed.startsWith('#EXT-X-STREAM-INF') && !/CODECS=/i.test(line)
            ? `${line},CODECS="avc1.4d002a,mp4a.40.2"`
            : line

        return withCodecs.replace(/URI="([^"]+)"/g, (_match: string, value: string) => {
          return `URI="${rewritePlexRelativeUrl(value, target, serverUrl, token)}"`
        })
      }

      return rewritePlexRelativeUrl(trimmed, target, serverUrl, token)
    })
    .join('\n')
}

function rewritePlexRelativeUrl(value: string, target: URL, serverUrl: string, token?: string) {
  const resolved = new URL(value, target)
  const proxyUrl = new URL('/api/plex', 'http://localhost')

  proxyUrl.searchParams.set('serverUrl', serverUrl)
  proxyUrl.searchParams.set('path', resolved.pathname)
  proxyUrl.searchParams.set('accept', '*/*')

  if (resolved.search) {
    resolved.searchParams.forEach((paramValue, key) => {
      proxyUrl.searchParams.set(key, paramValue)
    })
  }

  if (token) {
    proxyUrl.searchParams.set('token', token)
  }

  return `${proxyUrl.pathname}${proxyUrl.search}`
}

function xmlEscape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
}

function encodeDashTemplateValue(value: string) {
  return encodeURIComponent(value)
    .replaceAll('%24RepresentationID%24', '$RepresentationID$')
    .replaceAll('%24Number%24', '$Number$')
}

function sendJson(response: ServerResponse, statusCode: number, body: object) {
  response.statusCode = statusCode
  response.setHeader('Content-Type', 'application/json')
  response.end(JSON.stringify(body))
}

// https://vite.dev/config/
export default defineConfig({
  // Bind to the LAN so the app is reachable from a phone on the same network.
  // allowedHosts: true lets the .local hostname through Vite's host check.
  // Port 3111 is reserved for matinee via Port Keeper (portman); strictPort
  // makes Vite fail loudly instead of drifting to another port on a conflict.
  server: {
    host: true,
    port: 3111,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: true,
    port: 3111,
    strictPort: true,
    allowedHosts: true,
  },
  plugins: [
    vue(),
    {
      name: 'matinee-plex-api-helper',
      configureServer(server) {
        server.middlewares.use(plexDevMiddleware())
      },
      configurePreviewServer(server) {
        server.middlewares.use(plexDevMiddleware())
      },
    },
  ],
})
