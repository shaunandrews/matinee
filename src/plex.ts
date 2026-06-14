export type PlexConnection = {
  serverUrl: string
  token: string
}

export type DiscoveredPlexServer = {
  name: string
  host: string
  port: number
  machineIdentifier?: string
  version?: string
  serverUrl: string
}

export type PlexServerInfo = {
  friendlyName: string
  machineIdentifier: string
  version: string
}

export type PlexLibrarySection = {
  key: string
  title: string
  type: string
  itemCount: number
}

export type PlexMediaPart = {
  id: string
  key: string
  container?: string
  size?: string
}

export type PlexMediaStream = {
  id: string
  streamType: string
  codec?: string
  language?: string
  title?: string
}

export type PlexMedia = {
  id: string
  videoCodec?: string
  audioCodec?: string
  videoResolution?: string
  container?: string
  parts: PlexMediaPart[]
}

export type PlexMediaItem = {
  ratingKey: string
  key: string
  title: string
  type: string
  year?: string
  summary?: string
  thumb?: string
  art?: string
  duration?: string
  addedAt?: string
  parentRatingKey?: string
  grandparentRatingKey?: string
  grandparentTitle?: string
  parentTitle?: string
  index?: string
  parentIndex?: string
  childCount?: string
  subtype?: string
  rating?: string
  viewOffset?: string
  viewCount?: string
  lastViewedAt?: string
  leafCount?: string
  viewedLeafCount?: string
  media: PlexMedia[]
}

export type PlexLogEntry = {
  id: number
  level: 'info' | 'error'
  message: string
  detail?: string
  timestamp: string
}

export type PlexTranscodeDecision = {
  generalDecisionCode?: string
  generalDecisionText?: string
  mdeDecisionCode?: string
  mdeDecisionText?: string
  transcodeDecisionCode?: string
  transcodeDecisionText?: string
  protocol?: string
  container?: string
  videoCodec?: string
  audioCodec?: string
  videoDecision?: string
  audioDecision?: string
  raw: Record<string, string>
}

type PlexDocument = {
  container: Element
  document: Document
}

type PlexLogger = (entry: Omit<PlexLogEntry, 'id' | 'timestamp'>) => void

let logger: PlexLogger | undefined

export function setPlexLogger(nextLogger: PlexLogger) {
  logger = nextLogger
}

export function normalizeServerUrl(value: string) {
  return value.trim().replace(/\/+$/, '')
}

export function makePlexUrl(connection: PlexConnection, path: string, params?: Record<string, string>) {
  const serverUrl = normalizeServerUrl(connection.serverUrl)
  const url = new URL('/api/plex', window.location.origin)

  url.searchParams.set('serverUrl', serverUrl)
  url.searchParams.set('path', path.startsWith('/') ? path : `/${path}`)

  if (connection.token.trim()) {
    url.searchParams.set('token', connection.token.trim())
  }

  Object.entries(params ?? {}).forEach(([key, value]) => {
    url.searchParams.set(key, value)
  })

  return url.toString()
}

export function makePlexResourceUrl(connection: PlexConnection, path?: string) {
  if (!path) {
    return ''
  }

  return makePlexUrl(connection, path)
}

export function makePlexHlsTranscodeUrl(
  connection: PlexConnection,
  item: PlexMediaItem,
  sessionId: string,
) {
  return makePlexTranscodeUrl(connection, item, sessionId, 'start.m3u8')
}

function makePlexTranscodeUrl(
  connection: PlexConnection,
  item: PlexMediaItem,
  sessionId: string,
  endpoint: 'start.m3u8' | 'decision',
) {
  return makePlexUrl(connection, `/video/:/transcode/universal/${endpoint}`, {
    accept: endpoint === 'decision' ? 'application/xml' : 'application/vnd.apple.mpegurl',
    hasMDE: '1',
    protocol: 'hls',
    location: 'lan',
    directPlay: '0',
    directStream: '0',
    directStreamAudio: '0',
    mediaIndex: '0',
    partIndex: '0',
    plexPath: `/library/metadata/${item.ratingKey}`,
    session: sessionId,
    transcodeSessionId: sessionId,
    offset: '0',
    fastSeek: '1',
    audioBoost: '100',
    audioChannelCount: '2',
    mediaBufferSize: '102400',
    subtitles: 'none',
    subtitleSize: '100',
    videoBitrate: '12000',
    videoQuality: '60',
    videoResolution: '1920x1080',
    'X-Plex-Product': 'Plex Web',
    'X-Plex-Version': '4.147.1',
    'X-Plex-Platform': 'Chrome',
    'X-Plex-Device': 'Linux',
    'X-Plex-Device-Name': 'Plex Web',
    'X-Plex-Client-Profile-Name': 'Plex Web',
    'X-Plex-Client-Profile-Extra':
      'add-transcode-target(type=videoProfile&context=streaming&protocol=hls&container=mpegts&videoCodec=h264&audioCodec=aac)+add-limitation(scope=videoCodec&scopeName=h264&type=upperBound&name=video.level&value=42&replace=true)',
  })
}

export async function discoverPlexServers(): Promise<DiscoveredPlexServer[]> {
  logInfo('Scanning local network for Plex servers.')
  const response = await fetch('/api/discover-plex')

  if (!response.ok) {
    const text = await response.text()
    logError(`Discovery failed with ${response.status} ${response.statusText}`, text)
    throw new Error(`Discovery failed with ${response.status} ${response.statusText}`)
  }

  const body = (await response.json()) as { servers?: DiscoveredPlexServer[] }
  logInfo(`Discovery found ${body.servers?.length ?? 0} Plex server(s).`)
  return body.servers ?? []
}

export async function fetchServerInfo(connection: PlexConnection): Promise<PlexServerInfo> {
  const { container } = await fetchPlexXml(connection, '/')

  return {
    friendlyName: attr(container, 'friendlyName', 'Plex Media Server'),
    machineIdentifier: attr(container, 'machineIdentifier', ''),
    version: attr(container, 'version', 'Unknown'),
  }
}

export async function fetchLibraries(connection: PlexConnection): Promise<PlexLibrarySection[]> {
  const { container } = await fetchPlexXml(connection, '/library/sections')

  return children(container, 'Directory').map((directory) => ({
    key: attr(directory, 'key'),
    title: attr(directory, 'title', 'Untitled library'),
    type: attr(directory, 'type', 'library'),
    itemCount: Number(attr(directory, 'count', '0')),
  }))
}

export async function fetchLibraryItems(
  connection: PlexConnection,
  sectionKey: string,
  sort = '',
): Promise<PlexMediaItem[]> {
  const { container } = await fetchPlexXml(connection, `/library/sections/${sectionKey}/all`, {
    'X-Plex-Container-Start': '0',
    'X-Plex-Container-Size': '100',
    ...(sort ? { sort } : {}),
  })

  return [...children(container, 'Video'), ...children(container, 'Directory')].map(parseMediaItem)
}

export async function fetchCollections(
  connection: PlexConnection,
  sectionKey: string,
): Promise<PlexMediaItem[]> {
  const { container } = await fetchPlexXml(connection, `/library/sections/${sectionKey}/collections`)

  return children(container, 'Directory').map(parseMediaItem)
}

export async function fetchCollectionChildren(
  connection: PlexConnection,
  ratingKey: string,
  sort = '',
): Promise<PlexMediaItem[]> {
  const { container } = await fetchPlexXml(
    connection,
    `/library/collections/${ratingKey}/children`,
    sort ? { sort } : undefined,
  )

  return [...children(container, 'Video'), ...children(container, 'Directory')].map(parseMediaItem)
}

export async function fetchChildren(
  connection: PlexConnection,
  ratingKey: string,
): Promise<PlexMediaItem[]> {
  const { container } = await fetchPlexXml(connection, `/library/metadata/${ratingKey}/children`)

  return [...children(container, 'Video'), ...children(container, 'Directory')].map(parseMediaItem)
}

// A single library section's On Deck: Plex natively mixes partially-watched
// items and the next unwatched episode of shows you're partway through — exactly
// the "Continue Watching" semantics — scoped to one library so each library has
// its own row rather than a single global mix.
export async function fetchOnDeck(
  connection: PlexConnection,
  sectionKey: string,
): Promise<PlexMediaItem[]> {
  const { container } = await fetchPlexXml(connection, `/library/sections/${sectionKey}/onDeck`)

  return [...children(container, 'Video'), ...children(container, 'Directory')].map(parseMediaItem)
}

// Re-read a single item's metadata so the UI can reflect updated progress
// (viewOffset/viewCount) after playback or a manual watched-state change without
// reloading the whole library.
export async function fetchItemMetadata(
  connection: PlexConnection,
  ratingKey: string,
): Promise<PlexMediaItem | null> {
  const { container } = await fetchPlexXml(connection, `/library/metadata/${ratingKey}`)
  const element = children(container, 'Video')[0] ?? children(container, 'Directory')[0]

  return element ? parseMediaItem(element) : null
}

export async function fetchTranscodeDecision(
  connection: PlexConnection,
  item: PlexMediaItem,
  sessionId: string,
): Promise<PlexTranscodeDecision> {
  const { container } = await fetchPlexXmlFromUrl(
    makePlexTranscodeUrl(connection, item, sessionId, 'decision'),
    '/video/:/transcode/universal/decision',
  )
  const media = container.querySelector('Media')
  const videoStream = container.querySelector('Stream[streamType="1"]')
  const audioStream = container.querySelector('Stream[streamType="2"]')
  const raw = Object.fromEntries(
    Array.from(container.attributes).map((attribute) => [attribute.name, attribute.value]),
  )

  return {
    generalDecisionCode: attr(container, 'generalDecisionCode'),
    generalDecisionText: attr(container, 'generalDecisionText'),
    mdeDecisionCode: attr(container, 'mdeDecisionCode'),
    mdeDecisionText: attr(container, 'mdeDecisionText'),
    transcodeDecisionCode: attr(container, 'transcodeDecisionCode'),
    transcodeDecisionText: attr(container, 'transcodeDecisionText'),
    protocol: media ? attr(media, 'protocol') : '',
    container: media ? attr(media, 'container') : '',
    videoCodec: media ? attr(media, 'videoCodec') : '',
    audioCodec: media ? attr(media, 'audioCodec') : '',
    videoDecision: videoStream ? attr(videoStream, 'decision') : '',
    audioDecision: audioStream ? attr(audioStream, 'decision') : '',
    raw,
  }
}

// Plex's library agent identifier, required on every timeline/scrobble call so
// the server attributes the progress update to the right metadata source.
const PLEX_LIBRARY_IDENTIFIER = 'com.plexapp.plugins.library'

export type TimelineState = 'playing' | 'paused' | 'stopped'

// Report playback position to Plex. This is what updates `viewOffset` on the
// server and drives On Deck / Continue Watching across every Plex client.
export async function reportTimeline(
  connection: PlexConnection,
  params: { ratingKey: string; state: TimelineState; timeMs: number; durationMs: number },
): Promise<void> {
  await sendPlexCommand(connection, '/:/timeline', {
    ratingKey: params.ratingKey,
    key: `/library/metadata/${params.ratingKey}`,
    identifier: PLEX_LIBRARY_IDENTIFIER,
    state: params.state,
    time: String(Math.max(0, Math.round(params.timeMs))),
    duration: String(Math.max(0, Math.round(params.durationMs))),
  })
}

// Mark an item watched (increments viewCount, clears the resume offset).
export async function scrobble(connection: PlexConnection, ratingKey: string): Promise<void> {
  await sendPlexCommand(connection, '/:/scrobble', {
    identifier: PLEX_LIBRARY_IDENTIFIER,
    key: ratingKey,
  })
}

// Mark an item unwatched. Plex also clears any resume offset as a side effect,
// which is how we implement "Clear resume point".
export async function unscrobble(connection: PlexConnection, ratingKey: string): Promise<void> {
  await sendPlexCommand(connection, '/:/unscrobble', {
    identifier: PLEX_LIBRARY_IDENTIFIER,
    key: ratingKey,
  })
}

// Permanently delete an item (movie, show, season, or episode) from Plex. With
// the server's "Allow media deletion" setting enabled, this also removes the
// underlying files from disk, freeing space. There is no undo.
export async function deleteMediaItem(connection: PlexConnection, ratingKey: string): Promise<void> {
  const requestUrl = makePlexUrl(connection, `/library/metadata/${ratingKey}`)

  logInfo(`Deleting Plex item ${ratingKey}`)

  const response = await fetch(requestUrl, { method: 'DELETE' })

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    logError(`Delete ${ratingKey} failed`, `${response.status} ${response.statusText} ${preview(text)}`)
    throw new Error(
      `Plex refused to delete this item (${response.status} ${response.statusText}). ` +
        'Make sure "Allow media deletion" is enabled in the Plex server settings.',
    )
  }
}

async function sendPlexCommand(
  connection: PlexConnection,
  path: string,
  params: Record<string, string>,
): Promise<void> {
  const requestUrl = makePlexUrl(connection, path, params)

  logInfo(`Plex command ${path}`, JSON.stringify(params))

  const response = await fetch(requestUrl)

  if (!response.ok) {
    const text = await response.text().catch(() => '')
    logError(`Plex command ${path} failed`, `${response.status} ${response.statusText} ${preview(text)}`)
    throw new Error(`Plex command ${path} failed with ${response.status} ${response.statusText}.`)
  }
}

async function fetchPlexXml(
  connection: PlexConnection,
  path: string,
  params?: Record<string, string>,
): Promise<PlexDocument> {
  const requestUrl = makePlexUrl(connection, path, {
    accept: 'application/xml',
    ...params,
  })

  return fetchPlexXmlFromUrl(requestUrl, path)
}

async function fetchPlexXmlFromUrl(requestUrl: string, path: string): Promise<PlexDocument> {
  logInfo(`Requesting Plex ${path}`)

  const response = await fetch(requestUrl, {
    headers: {
      Accept: 'application/xml',
    },
  })
  const contentType = response.headers.get('content-type') ?? 'unknown content type'
  const text = await response.text()

  logInfo(`Plex ${path} returned ${response.status} ${response.statusText}`, contentType)

  if (!response.ok) {
    logError(`Plex ${path} failed`, preview(text))
    throw new Error(`Plex returned ${response.status} ${response.statusText} for ${path}.`)
  }

  const document = new DOMParser().parseFromString(text, 'application/xml')
  const parseError = document.querySelector('parsererror')

  if (parseError) {
    const detail = [
      `Endpoint: ${path}`,
      `Content-Type: ${contentType}`,
      `Response bytes: ${text.length}`,
      `Parser: ${parseError.textContent?.trim() ?? 'Unknown parser error'}`,
      `Preview: ${preview(text)}`,
    ].join('\n')

    logError(`Could not parse Plex XML from ${path}`, detail)
    throw new Error(`Plex returned invalid XML for ${path}. See logs/matinee-plex.log for the response preview.`)
  }

  const container = document.querySelector('MediaContainer')

  if (!container) {
    logError(`Plex ${path} had no MediaContainer`, preview(text))
    throw new Error(`Plex response for ${path} did not include a MediaContainer.`)
  }

  return { container, document }
}

function parseMediaItem(element: Element): PlexMediaItem {
  return {
    ratingKey: attr(element, 'ratingKey', attr(element, 'key')),
    key: attr(element, 'key'),
    title: attr(element, 'title', 'Untitled'),
    type: attr(element, 'type', element.tagName.toLowerCase()),
    year: attr(element, 'year'),
    summary: attr(element, 'summary'),
    thumb: attr(element, 'thumb'),
    art: attr(element, 'art'),
    duration: attr(element, 'duration'),
    addedAt: attr(element, 'addedAt'),
    parentRatingKey: attr(element, 'parentRatingKey'),
    grandparentRatingKey: attr(element, 'grandparentRatingKey'),
    grandparentTitle: attr(element, 'grandparentTitle'),
    parentTitle: attr(element, 'parentTitle'),
    index: attr(element, 'index'),
    parentIndex: attr(element, 'parentIndex'),
    childCount: attr(element, 'childCount'),
    subtype: attr(element, 'subtype'),
    rating: attr(element, 'rating'),
    viewOffset: attr(element, 'viewOffset'),
    viewCount: attr(element, 'viewCount'),
    lastViewedAt: attr(element, 'lastViewedAt'),
    leafCount: attr(element, 'leafCount'),
    viewedLeafCount: attr(element, 'viewedLeafCount'),
    media: children(element, 'Media').map((media) => ({
      id: attr(media, 'id'),
      videoCodec: attr(media, 'videoCodec'),
      audioCodec: attr(media, 'audioCodec'),
      videoResolution: attr(media, 'videoResolution'),
      container: attr(media, 'container'),
      parts: children(media, 'Part').map((part) => ({
        id: attr(part, 'id'),
        key: attr(part, 'key'),
        container: attr(part, 'container'),
        size: attr(part, 'size'),
      })),
    })),
  }
}

function children(element: Element, tagName: string) {
  return Array.from(element.children).filter((child) => child.tagName === tagName)
}

function attr(element: Element, name: string, fallback = '') {
  return element.getAttribute(name) ?? fallback
}

function preview(text: string) {
  return text.replace(/\s+/g, ' ').trim().slice(0, 800)
}

function logInfo(message: string, detail?: string) {
  logger?.({ level: 'info', message, detail })
}

function logError(message: string, detail?: string) {
  logger?.({ level: 'error', message, detail })
}
