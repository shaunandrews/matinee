<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  discoverPlexServers,
  fetchChildren,
  fetchLibraries,
  fetchLibraryItems,
  fetchServerInfo,
  fetchTranscodeDecision,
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
import ConnectView from './components/ConnectView.vue'
import LibraryView from './components/LibraryView.vue'
import { useFloatingPanel } from './composables/useFloatingPanel'
import { useNowPlaying } from './composables/useNowPlaying'

const STORAGE_KEY = 'matinee.plexConnection'
const UI_STORAGE_KEY = 'matinee.uiState'

type SeasonGroup = {
  season: PlexMediaItem
  episodes: PlexMediaItem[]
}

type PlaybackProgress = {
  currentTime: number
  duration: number
  paused: boolean
}

type LibraryMediaItem = PlexMediaItem & {
  libraryKey: string
  libraryTitle: string
}

const NEXT_UP_WINDOW_SECONDS = 30

const serverUrl = ref('')
const token = ref('')
const serverInfo = ref<PlexServerInfo | null>(null)
const libraries = ref<PlexLibrarySection[]>([])
const selectedLibraryKey = ref('')
const mediaItems = ref<LibraryMediaItem[]>([])
const allMediaItems = ref<LibraryMediaItem[]>([])
const libraryItemsByKey = ref<Record<string, LibraryMediaItem[]>>({})
const selectedItem = ref<PlexMediaItem | null>(null)
const selectedShowSeasons = ref<SeasonGroup[]>([])
const discoveredServers = ref<DiscoveredPlexServer[]>([])
const query = ref('')
const isConnecting = ref(false)
const isDiscovering = ref(false)
const isLoadingLibrary = ref(false)
const isLoadingGlobalSearch = ref(false)
const isLoadingShow = ref(false)
const error = ref('')
const playbackDecision = ref<PlexTranscodeDecision | null>(null)
const floatingPlayer = useFloatingPanel()
const playbackProgress = ref<PlaybackProgress>({ currentTime: 0, duration: 0, paused: true })
const nextUpItem = ref<PlexMediaItem | null>(null)
const seasonGroupsByShowKey = new Map<string, SeasonGroup[]>()

const hasConnection = computed(() => Boolean(serverInfo.value && libraries.value.length))
const connection = computed<PlexConnection>(() => ({
  serverUrl: normalizeServerUrl(serverUrl.value),
  token: token.value.trim(),
}))
const nowPlaying = useNowPlaying(connection)
const filteredItems = computed(() => {
  const needle = query.value.trim().toLowerCase()

  if (!needle) {
    return mediaItems.value
  }

  const sourceItems = allMediaItems.value.length ? allMediaItems.value : mediaItems.value

  return sourceItems.filter((item) => {
    return [item.title, item.year, item.summary].some((value) => value?.toLowerCase().includes(needle))
  })
})
const selectedIsPlayable = computed(() =>
  Boolean(selectedItem.value && !['show', 'season'].includes(selectedItem.value.type)),
)
const isSelectedNowPlaying = computed(
  () => Boolean(selectedItem.value && selectedItem.value.ratingKey === nowPlaying.item.value?.ratingKey),
)
const selectedMedia = computed(() => selectedItem.value?.media[0])
const selectedPart = computed(() => selectedMedia.value?.parts[0])
const selectedThumb = computed(() => makePlexResourceUrl(connection.value, selectedItem.value?.thumb))
const selectedPlaybackMode = computed<'direct' | 'transcode'>(() =>
  selectedIsPlayable.value ? 'transcode' : 'direct',
)
const isEmbeddedElectronBrowser = computed(() => /Electron\/|Code\//.test(navigator.userAgent))
const externalBrowserUrl = computed(() => {
  const url = new URL(window.location.href)
  url.hostname = '127.0.0.1'
  return url.toString()
})
const nextUpRemainingSeconds = computed(() => {
  const duration = playbackProgress.value.duration
  const currentTime = playbackProgress.value.currentTime

  if (!nextUpItem.value || !Number.isFinite(duration) || duration <= 0) {
    return 0
  }

  const remaining = Math.ceil(duration - currentTime)

  return remaining > 0 && remaining <= NEXT_UP_WINDOW_SECONDS ? remaining : 0
})
const shouldShowNextUp = computed(() => nextUpRemainingSeconds.value > 0)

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
      nowPlayingItem: nowPlaying.item.value
        ? {
            ratingKey: nowPlaying.item.value.ratingKey,
            title: nowPlaying.item.value.title,
            type: nowPlaying.item.value.type,
          }
        : null,
      playbackMode: nowPlaying.playbackMode.value,
      userAgent: navigator.userAgent,
      mediaSourceSupport: getMediaSupportSnapshot(),
    }),
  }).catch(() => undefined)
}

setPlexLogger((entry) => {
  addLog(entry)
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
    nowPlaying.restore()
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
  [nowPlaying.item, nowPlaying.playbackMode],
  async () => {
    playbackProgress.value = { currentTime: 0, duration: 0, paused: true }
    nextUpItem.value = await getNextUpItem(nowPlaying.item.value)

    if (nowPlaying.playbackMode.value === 'transcode') {
      await loadPlaybackDecision()
    }
  },
  { flush: 'post' },
)

watch(query, () => {
  saveUiState({ query: query.value })

  if (query.value.trim()) {
    void loadAllLibraries()
  }
})

async function connect(preferredLibraryKey = readUiState().selectedLibraryKey) {
  error.value = ''
  isConnecting.value = true
  mediaItems.value = []
  allMediaItems.value = []
  libraryItemsByKey.value = {}
  selectedItem.value = null
  selectedShowSeasons.value = []
  nextUpItem.value = null
  seasonGroupsByShowKey.clear()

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

    if (query.value.trim()) {
      void loadAllLibraries()
    }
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
  nextUpItem.value = null
  seasonGroupsByShowKey.clear()

  try {
    const section = libraries.value.find((library) => library.key === sectionKey)
    mediaItems.value = section ? await getLibraryItems(section) : []
  } catch (err) {
    mediaItems.value = []
    error.value = friendlyError(err)
  } finally {
    isLoadingLibrary.value = false
  }
}

async function loadAllLibraries() {
  if (!libraries.value.length || isLoadingGlobalSearch.value) {
    return
  }

  error.value = ''
  isLoadingGlobalSearch.value = true

  try {
    await Promise.all(libraries.value.map((library) => getLibraryItems(library)))
    allMediaItems.value = libraries.value.flatMap((library) => libraryItemsByKey.value[library.key] ?? [])
  } catch (err) {
    error.value = friendlyError(err)
  } finally {
    isLoadingGlobalSearch.value = false
  }
}

async function getLibraryItems(section: PlexLibrarySection) {
  const cachedItems = libraryItemsByKey.value[section.key]

  if (cachedItems) {
    return cachedItems
  }

  const items = (await fetchLibraryItems(connection.value, section.key)).map((item) => ({
    ...item,
    libraryKey: section.key,
    libraryTitle: section.title,
  }))

  libraryItemsByKey.value = {
    ...libraryItemsByKey.value,
    [section.key]: items,
  }

  return items
}

async function selectItem(item: PlexMediaItem) {
  selectedItem.value = item
  selectedShowSeasons.value = []
  saveUiState({
    selectedLibraryKey: selectedLibraryKey.value,
    selectedRatingKey: item.ratingKey,
  })

  if (item.type === 'show') {
    await loadShow(item)
  }
}

function closeSelectedItem() {
  selectedItem.value = null
  selectedShowSeasons.value = []
  saveUiState({ selectedRatingKey: '' })
}

async function playItem(item: PlexMediaItem) {
  if (!nowPlaying.play(item)) {
    return
  }

  playbackProgress.value = { currentTime: 0, duration: 0, paused: true }
  nextUpItem.value = await getNextUpItem(item)
  floatingPlayer.reset()
  playbackDecision.value = null
}

function stopPlayback() {
  nowPlaying.stop()
  playbackProgress.value = { currentTime: 0, duration: 0, paused: true }
  nextUpItem.value = null
  playbackDecision.value = null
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
    seasonGroupsByShowKey.set(show.ratingKey, groups)
  } catch (err) {
    selectedShowSeasons.value = []
    error.value = friendlyError(err)
  } finally {
    isLoadingShow.value = false
  }
}

async function getNextUpItem(item: PlexMediaItem | null): Promise<PlexMediaItem | null> {
  if (!item) {
    return null
  }

  if (item.type === 'episode') {
    const nextEpisode = await getNextEpisode(item)

    if (nextEpisode) {
      return nextEpisode
    }

    return getNextLibraryPlayableItem(item.grandparentRatingKey)
  }

  return getNextLibraryPlayableItem(item.ratingKey)
}

async function getNextEpisode(episode: PlexMediaItem) {
  const showKey = episode.grandparentRatingKey

  if (!showKey) {
    return null
  }

  const groups = await getSeasonGroups(showKey)
  const episodes = groups.flatMap((group) => group.episodes)
  const index = episodes.findIndex((candidate) => candidate.ratingKey === episode.ratingKey)

  return index >= 0 ? episodes[index + 1] ?? null : null
}

async function getNextLibraryPlayableItem(afterRatingKey?: string) {
  const startIndex = mediaItems.value.findIndex((item) => item.ratingKey === afterRatingKey)

  if (afterRatingKey && startIndex < 0) {
    return null
  }

  for (const item of mediaItems.value.slice(Math.max(startIndex + 1, 0))) {
    if (item.type === 'show') {
      const firstEpisode = await getFirstEpisode(item)

      if (firstEpisode) {
        return firstEpisode
      }

      continue
    }

    if (item.type !== 'season') {
      return item
    }
  }

  return null
}

async function getFirstEpisode(show: PlexMediaItem) {
  const groups = await getSeasonGroups(show.ratingKey)

  return groups.flatMap((group) => group.episodes)[0] ?? null
}

async function getSeasonGroups(showKey: string) {
  const cached = seasonGroupsByShowKey.get(showKey)

  if (cached) {
    return cached
  }

  const seasons = await fetchChildren(connection.value, showKey)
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

  seasonGroupsByShowKey.set(showKey, groups)
  return groups
}

function updatePlaybackProgress(progress: PlaybackProgress) {
  playbackProgress.value = progress

  if (!progress.paused && nextUpItem.value && shouldShowNextUp.value && nextUpRemainingSeconds.value <= 1) {
    void playItem(nextUpItem.value)
  }
}

async function loadPlaybackDecision() {
  const item = nowPlaying.item.value

  if (!item || item.type === 'show' || !connection.value.serverUrl) {
    playbackDecision.value = null
    return
  }

  try {
    const decision = await fetchTranscodeDecision(connection.value, item, nowPlaying.sessionId.value)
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

function friendlyError(err: unknown) {
  const message = err instanceof Error ? err.message : 'Something went wrong.'

  if (message.includes('Failed to fetch')) {
    return 'Could not reach Plex on this network. Make sure Plex is running, then scan again.'
  }

  return message
}
</script>

<template>
  <ConnectView
    v-if="!hasConnection"
    :discovered-servers="discoveredServers"
    :is-connecting="isConnecting"
    :is-discovering="isDiscovering"
    :error="error"
    @scan="scanNetwork"
    @select-server="selectDiscoveredServer"
  />

  <LibraryView
    v-else
    :libraries="libraries"
    :selected-library-key="selectedLibraryKey"
    :query="query"
    :filtered-items="filteredItems"
    :selected-item="selectedItem"
    :selected-thumb="selectedThumb"
    :selected-media="selectedMedia"
    :selected-part="selectedPart"
    :selected-is-playable="selectedIsPlayable"
    :is-selected-now-playing="isSelectedNowPlaying"
    :selected-playback-mode="selectedPlaybackMode"
    :selected-show-seasons="selectedShowSeasons"
    :is-loading-library="isLoadingLibrary || isLoadingGlobalSearch"
    :is-loading-show="isLoadingShow"
    :connection="connection"
    :now-playing-item="nowPlaying.item.value"
    :active-player-source="nowPlaying.activePlayerSource.value"
    :now-playing-playback-mode="nowPlaying.playbackMode.value"
    :now-playing-playback-note="nowPlaying.playbackNote.value"
    :play-request-id="nowPlaying.playRequestId.value"
    :next-up-item="nextUpItem"
    :next-up-countdown="nextUpRemainingSeconds"
    :show-next-up="shouldShowNextUp"
    :is-embedded-browser="isEmbeddedElectronBrowser"
    :external-browser-url="externalBrowserUrl"
    :is-player-full-size="floatingPlayer.isFullSize.value"
    :player-style="floatingPlayer.style.value"
    @select-library="selectedLibraryKey = $event"
    @update-query="query = $event"
    @select-item="selectItem"
    @close-item="closeSelectedItem"
    @play-item="playItem"
    @player-drag-start="floatingPlayer.startDrag"
    @player-resize-start="floatingPlayer.startResize"
    @player-full-size-toggle="floatingPlayer.toggleFullSize"
    @player-log="addLog"
    @player-media-size="floatingPlayer.fitToMedia"
    @player-progress="updatePlaybackProgress"
    @play-next-up="nextUpItem && playItem(nextUpItem)"
    @stop-playback="stopPlayback"
  />
</template>
