<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  discoverPlexServers,
  fetchChildren,
  fetchLibraries,
  fetchLibraryItems,
  fetchServerInfo,
  fetchTranscodeDecision,
  makePlexHlsTranscodeUrl,
  makePlexResourceUrl,
  normalizeServerUrl,
  setPlexLogger,
  type DiscoveredPlexServer,
  type PlexConnection,
  type PlexLibrarySection,
  type PlexLogEntry,
  type PlexMediaItem,
  type PlexServerInfo,
  type PlexTranscodeDecision,
} from './plex'
import PlexPlayer from './components/PlexPlayer.vue'

const STORAGE_KEY = 'matinee.plexConnection'
const UI_STORAGE_KEY = 'matinee.uiState'

type SeasonGroup = {
  season: PlexMediaItem
  episodes: PlexMediaItem[]
}

const serverUrl = ref('')
const token = ref('')
const serverInfo = ref<PlexServerInfo | null>(null)
const libraries = ref<PlexLibrarySection[]>([])
const selectedLibraryKey = ref('')
const mediaItems = ref<PlexMediaItem[]>([])
const selectedItem = ref<PlexMediaItem | null>(null)
const selectedShowSeasons = ref<SeasonGroup[]>([])
const discoveredServers = ref<DiscoveredPlexServer[]>([])
const query = ref('')
const playbackSessionId = ref(crypto.randomUUID())
const isConnecting = ref(false)
const isDiscovering = ref(false)
const isLoadingLibrary = ref(false)
const isLoadingShow = ref(false)
const error = ref('')
const playbackDecision = ref<PlexTranscodeDecision | null>(null)

function addLog(entry: Omit<PlexLogEntry, 'id' | 'timestamp'>) {
  const timestamp = new Date().toLocaleTimeString()

  void fetch('/api/log', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...entry,
      timestamp,
      selectedItem: selectedItem.value
        ? {
            ratingKey: selectedItem.value.ratingKey,
            title: selectedItem.value.title,
            type: selectedItem.value.type,
          }
        : null,
      playbackMode: activePlaybackMode.value,
      userAgent: navigator.userAgent,
      mediaSourceSupport: getMediaSupportSnapshot(),
    }),
  }).catch(() => undefined)
}

setPlexLogger((entry) => {
  addLog(entry)
})

const hasConnection = computed(() => Boolean(serverInfo.value && libraries.value.length))
const activeLibrary = computed(() =>
  libraries.value.find((library) => library.key === selectedLibraryKey.value),
)
const connection = computed<PlexConnection>(() => ({
  serverUrl: normalizeServerUrl(serverUrl.value),
  token: token.value.trim(),
}))
const filteredItems = computed(() => {
  const needle = query.value.trim().toLowerCase()

  if (!needle) {
    return mediaItems.value
  }

  return mediaItems.value.filter((item) => {
    return [item.title, item.year, item.summary].some((value) => value?.toLowerCase().includes(needle))
  })
})
const playableSource = computed(() => {
  const key = selectedPart.value?.key

  return key ? makePlexResourceUrl(connection.value, key) : ''
})
const transcodeSource = computed(() =>
  selectedItem.value
    ? makePlexHlsTranscodeUrl(connection.value, selectedItem.value, playbackSessionId.value)
    : '',
)
const selectedMedia = computed(() => selectedItem.value?.media[0])
const selectedPart = computed(() => selectedMedia.value?.parts[0])
const selectedThumb = computed(() => makePlexResourceUrl(connection.value, selectedItem.value?.thumb))
const playbackNote = computed(() => {
  const item = selectedItem.value
  const media = selectedMedia.value

  if (!item || !media || item.type === 'show' || item.type === 'season') {
    return ''
  }

  const warnings = []
  const container = media.container || selectedPart.value?.container
  const videoCodec = media.videoCodec
  const audioCodec = media.audioCodec

  if (container && !['mp4', 'm4v', 'mov'].includes(container.toLowerCase())) {
    warnings.push(`${container.toUpperCase()} containers often do not direct-play in browsers`)
  }

  if (videoCodec && !['h264', 'avc1'].includes(videoCodec.toLowerCase())) {
    warnings.push(`${videoCodec.toUpperCase()} video may require Plex transcoding`)
  }

  if (audioCodec && !['aac', 'mp3'].includes(audioCodec.toLowerCase())) {
    warnings.push(`${audioCodec.toUpperCase()} audio may not play in this browser`)
  }

  return warnings.join('. ')
})
const shouldPreferTranscode = computed(() =>
  Boolean(selectedItem.value && !['show', 'season'].includes(selectedItem.value.type)),
)
const activePlaybackMode = computed<'direct' | 'transcode'>(() =>
  shouldPreferTranscode.value ? 'transcode' : 'direct',
)
const activePlayerSource = computed(() =>
  activePlaybackMode.value === 'transcode' ? transcodeSource.value : playableSource.value,
)
const isEmbeddedElectronBrowser = computed(() => /Electron\/|Code\//.test(navigator.userAgent))
const externalBrowserUrl = computed(() => {
  const url = new URL(window.location.href)
  url.hostname = '127.0.0.1'
  return url.toString()
})

onMounted(() => {
  const saved = localStorage.getItem(STORAGE_KEY)
  const savedUiState = readUiState()
  query.value = savedUiState.query ?? ''

  if (!saved) {
    void scanNetwork()
    return
  }

  try {
    const parsed = JSON.parse(saved) as PlexConnection
    serverUrl.value = parsed.serverUrl || serverUrl.value
    token.value = parsed.token || ''
    void connect(savedUiState.selectedLibraryKey)
  } catch {
    localStorage.removeItem(STORAGE_KEY)
    void scanNetwork()
  }
})

watch(selectedLibraryKey, async (key) => {
  if (key) {
    saveUiState({
      selectedLibraryKey: key,
      selectedRatingKey: readUiState().selectedLibraryKey === key ? readUiState().selectedRatingKey : '',
    })
    await loadLibrary(key)
  }
})

watch(
  [selectedItem, activePlaybackMode],
  async () => {
    if (activePlaybackMode.value === 'transcode') {
      await loadPlaybackDecision()
    }
  },
  { flush: 'post' },
)

watch(query, () => {
  saveUiState({ query: query.value })
})

async function connect(preferredLibraryKey = readUiState().selectedLibraryKey) {
  error.value = ''
  isConnecting.value = true
  mediaItems.value = []
  selectedItem.value = null
  selectedShowSeasons.value = []

  try {
    const [info, sections] = await Promise.all([
      fetchServerInfo(connection.value),
      fetchLibraries(connection.value),
    ])

    localStorage.setItem(STORAGE_KEY, JSON.stringify(connection.value))
    serverInfo.value = info
    libraries.value = sections
    selectedLibraryKey.value =
      sections.find((section) => section.key === preferredLibraryKey)?.key ?? sections[0]?.key ?? ''
  } catch (err) {
    serverInfo.value = null
    libraries.value = []
    selectedLibraryKey.value = ''
    error.value = friendlyError(err)
    void scanNetwork()
  } finally {
    isConnecting.value = false
  }
}

async function scanNetwork() {
  error.value = ''
  isDiscovering.value = true

  try {
    discoveredServers.value = await discoverPlexServers()

    if (discoveredServers.value.length === 1 && !serverUrl.value.trim()) {
      serverUrl.value = discoveredServers.value[0].serverUrl
    }
  } catch (err) {
    error.value = friendlyError(err)
  } finally {
    isDiscovering.value = false
  }
}

async function selectDiscoveredServer(server: DiscoveredPlexServer) {
  serverUrl.value = server.serverUrl
  token.value = ''
  await connect()
}

async function loadLibrary(sectionKey: string) {
  error.value = ''
  isLoadingLibrary.value = true
  selectedItem.value = null
  selectedShowSeasons.value = []

  try {
    mediaItems.value = await fetchLibraryItems(connection.value, sectionKey)
    const savedUiState = readUiState()
    const savedItem =
      savedUiState.selectedLibraryKey === sectionKey
        ? mediaItems.value.find((item) => item.ratingKey === savedUiState.selectedRatingKey)
        : undefined
    const nextItem = savedItem ?? mediaItems.value[0]

    if (nextItem) {
      await selectItem(nextItem)
    }
  } catch (err) {
    mediaItems.value = []
    error.value = friendlyError(err)
  } finally {
    isLoadingLibrary.value = false
  }
}

async function selectItem(item: PlexMediaItem) {
  selectedItem.value = item
  selectedShowSeasons.value = []
  playbackDecision.value = null
  playbackSessionId.value = crypto.randomUUID()
  saveUiState({
    selectedLibraryKey: selectedLibraryKey.value,
    selectedRatingKey: item.ratingKey,
  })

  if (item.type === 'show') {
    await loadShow(item)
  }
}

async function loadShow(show: PlexMediaItem) {
  isLoadingShow.value = true
  error.value = ''

  try {
    const seasons = await fetchChildren(connection.value, show.ratingKey)
    const groups = await Promise.all(
      seasons
        .filter((season) => season.type === 'season')
        .map(async (season) => ({
          season,
          episodes: (await fetchChildren(connection.value, season.ratingKey)).filter(
            (episode) => episode.type === 'episode',
          ),
        })),
    )

    if (selectedItem.value?.ratingKey === show.ratingKey) {
      selectedShowSeasons.value = groups
    }
  } catch (err) {
    selectedShowSeasons.value = []
    error.value = friendlyError(err)
  } finally {
    isLoadingShow.value = false
  }
}

async function loadPlaybackDecision() {
  const item = selectedItem.value

  if (!item || item.type === 'show') {
    playbackDecision.value = null
    return
  }

  try {
    const decision = await fetchTranscodeDecision(connection.value, item, playbackSessionId.value)
    playbackDecision.value = decision
    addLog({
      level: 'info',
      message: 'Plex transcode decision',
      detail: [
        decision.generalDecisionText && `General: ${decision.generalDecisionText}`,
        decision.mdeDecisionText && `MDE: ${decision.mdeDecisionText}`,
        decision.transcodeDecisionText && `Transcode: ${decision.transcodeDecisionText}`,
        `Output: ${[
          decision.protocol,
          decision.container,
          decision.videoCodec,
          decision.audioCodec,
        ]
          .filter(Boolean)
          .join(' / ') || 'unknown'}`,
        `Streams: video=${decision.videoDecision || 'unknown'}, audio=${decision.audioDecision || 'unknown'}`,
      ]
        .filter(Boolean)
        .join('\n'),
    })
  } catch (err) {
    playbackDecision.value = null
    addLog({
      level: 'error',
      message: 'Could not get Plex transcode decision',
      detail: friendlyError(err),
    })
  }
}

function getMediaSupportSnapshot() {
  const mediaSource = window.MediaSource
  const supports = (type: string) => mediaSource?.isTypeSupported(type) ?? false

  return {
    hlsNative: document.createElement('video').canPlayType('application/vnd.apple.mpegurl'),
    mse: Boolean(mediaSource),
    h264Aac: supports('video/mp4; codecs="avc1.4d002a,mp4a.40.2"'),
    aac: supports('audio/mp4; codecs="mp4a.40.2"'),
    heAac: supports('audio/mp4; codecs="mp4a.40.5"'),
  }
}

function readUiState() {
  try {
    return JSON.parse(localStorage.getItem(UI_STORAGE_KEY) || '{}') as {
      selectedLibraryKey?: string
      selectedRatingKey?: string
      query?: string
    }
  } catch {
    return {}
  }
}

function saveUiState(nextState: Partial<ReturnType<typeof readUiState>>) {
  localStorage.setItem(
    UI_STORAGE_KEY,
    JSON.stringify({
      ...readUiState(),
      ...nextState,
    }),
  )
}

function formatDuration(duration?: string) {
  if (!duration) {
    return ''
  }

  const minutes = Math.round(Number(duration) / 60000)
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60

  return hours ? `${hours}h ${remainder}m` : `${minutes}m`
}

function friendlyError(err: unknown) {
  const message = err instanceof Error ? err.message : 'Something went wrong.'

  if (message.includes('Failed to fetch')) {
    return 'Could not reach Plex on this network. Make sure Plex is running, then scan again.'
  }

  return message
}
</script>

<template>
  <main v-if="!hasConnection" class="connect-screen">
    <section class="connect-panel" aria-label="Find Plex server">
      <p class="eyebrow">Matinee</p>
      <h1>Find Plex</h1>

      <p v-if="isConnecting">Connecting to your saved Plex server...</p>
      <p v-else-if="isDiscovering">Scanning your local network...</p>
      <p v-else-if="discoveredServers.length">Select a Plex server.</p>
      <p v-else>No Plex servers found yet.</p>

      <div v-if="discoveredServers.length" class="discovered">
        <button
          v-for="server in discoveredServers"
          :key="`${server.host}:${server.port}`"
          type="button"
          @click="selectDiscoveredServer(server)"
        >
          <strong>{{ server.name }}</strong>
          <small>{{ server.serverUrl }}</small>
        </button>
      </div>

      <button type="button" :disabled="isDiscovering || isConnecting" @click="scanNetwork">
        {{ isDiscovering ? 'Scanning...' : 'Scan again' }}
      </button>

      <p v-if="error" class="error">{{ error }}</p>
    </section>
  </main>

  <main v-else class="shell">
    <section class="sidebar" aria-label="Plex libraries">
      <div>
        <p class="eyebrow">Matinee</p>
        <h1>{{ serverInfo?.friendlyName }}</h1>
        <p class="meta">Plex Media Server {{ serverInfo?.version }}</p>
      </div>

      <nav class="libraries" aria-label="Libraries">
        <button
          v-for="library in libraries"
          :key="library.key"
          :class="{ active: library.key === selectedLibraryKey }"
          type="button"
          @click="selectedLibraryKey = library.key"
        >
          <span>{{ library.title }}</span>
          <small>{{ library.type }}</small>
        </button>
      </nav>
    </section>

    <section class="content" aria-label="Library contents">
      <header class="toolbar">
        <div>
          <p class="eyebrow">{{ activeLibrary?.type ?? 'Library' }}</p>
          <h2>{{ activeLibrary?.title }}</h2>
        </div>

        <input
          v-model="query"
          class="search"
          type="search"
          placeholder="Search loaded items"
          :disabled="!mediaItems.length"
        />
      </header>

      <div class="library-layout">
        <div class="media-list" :aria-busy="isLoadingLibrary">
          <div v-if="isLoadingLibrary" class="loading">Loading library...</div>

          <button
            v-for="item in filteredItems"
            v-else
            :key="item.ratingKey"
            :class="{ selected: item.ratingKey === selectedItem?.ratingKey }"
            class="media-row"
            type="button"
            @click="selectItem(item)"
          >
            <img
              v-if="item.thumb"
              :src="makePlexResourceUrl(connection, item.thumb)"
              :alt="`${item.title} poster`"
              loading="lazy"
            />
            <span v-else class="poster-fallback">{{ item.title.slice(0, 1) }}</span>

            <span class="media-copy">
              <strong>{{ item.title }}</strong>
              <small>
                {{ [item.year, item.type === 'show' ? 'show' : formatDuration(item.duration)].filter(Boolean).join(' / ') }}
              </small>
            </span>
          </button>

          <div v-if="!isLoadingLibrary && !filteredItems.length" class="loading">
            No items match this search.
          </div>
        </div>

        <article v-if="selectedItem" class="details">
          <div class="art">
            <img v-if="selectedThumb" :src="selectedThumb" :alt="`${selectedItem.title} poster`" />
          </div>

          <div class="details-copy">
            <p class="eyebrow">{{ selectedItem.type }}</p>
            <h2>{{ selectedItem.title }}</h2>
            <p class="meta">{{ [selectedItem.year, formatDuration(selectedItem.duration)].filter(Boolean).join(' / ') }}</p>
            <p v-if="selectedItem.summary" class="summary">{{ selectedItem.summary }}</p>

            <div v-if="selectedMedia" class="codec-strip">
              <span v-if="selectedItem.type !== 'show'">AUTO {{ activePlaybackMode.toUpperCase() }}</span>
              <span v-if="selectedMedia.container">{{ selectedMedia.container.toUpperCase() }}</span>
              <span v-if="selectedMedia.videoCodec">{{ selectedMedia.videoCodec.toUpperCase() }}</span>
              <span v-if="selectedMedia.audioCodec">{{ selectedMedia.audioCodec.toUpperCase() }}</span>
              <span v-if="selectedPart?.size">{{ Math.round(Number(selectedPart.size) / 1024 / 1024) }} MB</span>
            </div>
          </div>

          <section v-if="selectedItem.type === 'show'" class="episode-browser">
            <p v-if="isLoadingShow" class="hint">Loading seasons and episodes...</p>

            <div v-for="group in selectedShowSeasons" v-else :key="group.season.ratingKey" class="season-group">
              <h3>{{ group.season.title }}</h3>
              <button
                v-for="episode in group.episodes"
                :key="episode.ratingKey"
                type="button"
                @click="selectItem(episode)"
              >
                <span>{{ episode.index ? `${episode.index}. ` : '' }}{{ episode.title }}</span>
                <small>{{ formatDuration(episode.duration) }}</small>
              </button>
            </div>
          </section>

          <template v-else>
            <PlexPlayer
              :source="activePlayerSource"
              :mode="activePlaybackMode"
              :item-key="selectedItem.ratingKey"
              :item-type="selectedItem.type"
              :playback-note="playbackNote"
              :embedded-browser="isEmbeddedElectronBrowser"
              :external-browser-url="externalBrowserUrl"
              @log="addLog"
            />
          </template>
        </article>
      </div>
    </section>
  </main>
</template>
