<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  deleteMediaItem,
  discoverPlexServers,
  fetchChildren,
  fetchCollectionChildren,
  fetchCollections,
  fetchItemMetadata,
  fetchLibraries,
  fetchLibraryItems,
  fetchOnDeck,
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
import ChatBubble from './components/ChatBubble.vue'
import ChatPanel from './components/ChatPanel.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import { useFloatingPanel } from './composables/useFloatingPanel'
import { useNowPlaying } from './composables/useNowPlaying'
import { usePlexProgress } from './composables/usePlexProgress'
import { formatBytes, itemFileSize } from './utils/media'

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

type SortDirection = 'asc' | 'desc'
type SortOption = {
  key: string
  label: string
  field: string
  defaultDir: SortDirection
}

const NEXT_UP_WINDOW_SECONDS = 30

// Sort fields map to Plex's `sort` query param (field + ':asc'/':desc').
const LIBRARY_SORTS: SortOption[] = [
  { key: 'title', label: 'Title', field: 'titleSort', defaultDir: 'asc' },
  { key: 'added', label: 'Date Added', field: 'addedAt', defaultDir: 'desc' },
  { key: 'year', label: 'Release Year', field: 'year', defaultDir: 'desc' },
  { key: 'rating', label: 'Rating', field: 'rating', defaultDir: 'desc' },
]
// Inside a collection, "Collection order" (no sort param) keeps Plex's curated
// order, e.g. Bond films by release date.
const COLLECTION_ORDER: SortOption = {
  key: 'collection',
  label: 'Collection order',
  field: '',
  defaultDir: 'asc',
}
const ALL_SORTS = [COLLECTION_ORDER, ...LIBRARY_SORTS]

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
const pendingDelete = ref<PlexMediaItem | null>(null)
const isDeleting = ref(false)
const deleteError = ref('')
const playbackDecision = ref<PlexTranscodeDecision | null>(null)
const floatingPlayer = useFloatingPanel()
const playbackProgress = ref<PlaybackProgress>({ currentTime: 0, duration: 0, paused: true })
const nextUpItem = ref<PlexMediaItem | null>(null)
const onDeck = ref<PlexMediaItem[]>([])
// Seconds to seek to when the next play attaches: a Plex resume offset, 0 for a
// fresh start, or the live position when refreshing a stalled transcode stream.
const playbackStartOffset = ref(0)
const shuffleShowKey = ref<string | null>(null)
const seasonGroupsByShowKey = new Map<string, SeasonGroup[]>()

const browseMode = ref<'all' | 'collections'>('all')
const collections = ref<PlexMediaItem[]>([])
const activeCollection = ref<PlexMediaItem | null>(null)
const collectionItems = ref<PlexMediaItem[]>([])
const isLoadingCollections = ref(false)
const isLoadingCollectionItems = ref(false)
const collectionsBySection = new Map<string, PlexMediaItem[]>()
const collectionItemsByKey = new Map<string, PlexMediaItem[]>()

// Library/search and an open collection keep independent sort selections, so
// drilling into a collection (which defaults to its curated order) never
// clobbers the library sort you'll return to. Only the library sort persists.
const librarySortKey = ref('title')
const librarySortDir = ref<SortDirection>('asc')
const collectionSortKey = ref('collection')
const collectionSortDir = ref<SortDirection>('asc')
// Minimum grid column width in rem, controlled by the size slider and persisted
// like the sort selection.
const gridColumnMin = ref(8.5)

const hasConnection = computed(() => Boolean(serverInfo.value && libraries.value.length))
const connection = computed<PlexConnection>(() => ({
  serverUrl: normalizeServerUrl(serverUrl.value),
  token: token.value.trim(),
}))
const nowPlaying = useNowPlaying(connection)
const plexProgress = usePlexProgress(connection)
const isSearching = computed(() => Boolean(query.value.trim()))
const inCollection = computed(() => Boolean(activeCollection.value))
const sortKey = computed(() => (inCollection.value ? collectionSortKey.value : librarySortKey.value))
const sortDir = computed(() => (inCollection.value ? collectionSortDir.value : librarySortDir.value))
const sortOptions = computed<SortOption[]>(() => (inCollection.value ? ALL_SORTS : LIBRARY_SORTS))
const activeSort = computed(() => resolveSort(sortKey.value))
const canToggleSortDir = computed(() => Boolean(activeSort.value.field))
// The grid shows, in priority: search results, a drilled-in collection's
// members, the collection list, or the plain library. Library/collection views
// are sorted server-side; search results are sorted client-side here so the
// sort control stays meaningful while searching across libraries.
const gridItems = computed(() => {
  const needle = query.value.trim().toLowerCase()

  if (needle) {
    const sourceItems = allMediaItems.value.length ? allMediaItems.value : mediaItems.value
    const matches = sourceItems.filter((item) =>
      [item.title, item.year, item.summary].some((value) => value?.toLowerCase().includes(needle)),
    )

    return sortItemsClient(matches)
  }

  if (activeCollection.value) {
    return collectionItems.value
  }

  if (browseMode.value === 'collections') {
    return collections.value
  }

  return mediaItems.value
})
const showSortControl = computed(
  () => isSearching.value || Boolean(activeCollection.value) || browseMode.value === 'all',
)
const selectedIsPlayable = computed(() =>
  Boolean(selectedItem.value && !['show', 'season'].includes(selectedItem.value.type)),
)
const isSelectedNowPlaying = computed(
  () => Boolean(selectedItem.value && selectedItem.value.ratingKey === nowPlaying.item.value?.ratingKey),
)
const isSelectedShuffling = computed(
  () => Boolean(selectedItem.value && shuffleShowKey.value === selectedItem.value.ratingKey),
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

const deleteDialogTitle = computed(() =>
  pendingDelete.value ? `Delete “${describeDeleteTarget(pendingDelete.value)}”?` : '',
)
const deleteDialogMessage = computed(() => {
  const item = pendingDelete.value

  if (!item) {
    return ''
  }

  const subject =
    {
      movie: 'the movie file',
      episode: "this episode's file",
      season: 'every episode in this season',
      show: 'this show and all of its episodes',
    }[item.type] ?? 'this item'
  const size = itemFileSize(item)
  const freed = size > 0 ? ` and frees about ${formatBytes(size)}` : ''

  return `This permanently deletes ${subject} from your media server${freed}. This can't be undone.`
})

// A human label for the confirmation, qualifying episodes and seasons with their
// show so "Delete Episode 3?" is never ambiguous.
function describeDeleteTarget(item: PlexMediaItem) {
  if (item.type === 'episode' && item.grandparentTitle) {
    return `${item.grandparentTitle} – ${item.title}`
  }

  if (item.type === 'season' && item.parentTitle) {
    return `${item.parentTitle} – ${item.title}`
  }

  return item.title
}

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

  // Only library sorts persist; a saved collection-order key would be invalid here.
  if (savedUiState.sortKey && LIBRARY_SORTS.some((option) => option.key === savedUiState.sortKey)) {
    librarySortKey.value = savedUiState.sortKey
    librarySortDir.value = savedUiState.sortDir === 'desc' ? 'desc' : 'asc'
  }

  if (typeof savedUiState.gridSize === 'number') {
    gridColumnMin.value = savedUiState.gridSize
  }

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
    void loadOnDeck()
    await loadLibrary(key)
  }
})

watch(
  [nowPlaying.item, nowPlaying.playbackMode],
  async () => {
    // The now-playing item just changed (or cleared). Finalize the item that was
    // playing with a `stopped` timeline so Plex pins its resume offset, then
    // refresh that item and On Deck to reflect it.
    const stoppedRatingKey = plexProgress.reportStop()

    if (stoppedRatingKey) {
      void refreshItemProgress(stoppedRatingKey).then(loadOnDeck)
    }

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
  collectionsBySection.clear()
  collectionItemsByKey.clear()
  resetBrowseState()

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
  resetBrowseState()

  try {
    const section = libraries.value.find((library) => library.key === sectionKey)
    mediaItems.value = section ? await getLibraryItems(section, sortParam()) : []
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
    // Cross-library search uses Plex's default order (no sort param); the grid
    // applies the chosen sort client-side over the merged results.
    await Promise.all(libraries.value.map((library) => getLibraryItems(library)))
    allMediaItems.value = libraries.value.flatMap(
      (library) => libraryItemsByKey.value[libraryCacheKey(library.key, '')] ?? [],
    )
  } catch (err) {
    error.value = friendlyError(err)
  } finally {
    isLoadingGlobalSearch.value = false
  }
}

function libraryCacheKey(sectionKey: string, sort: string) {
  return `${sectionKey}|${sort}`
}

async function getLibraryItems(section: PlexLibrarySection, sort = '') {
  const cacheKey = libraryCacheKey(section.key, sort)
  const cachedItems = libraryItemsByKey.value[cacheKey]

  if (cachedItems) {
    return cachedItems
  }

  const items = (await fetchLibraryItems(connection.value, section.key, sort)).map((item) => ({
    ...item,
    libraryKey: section.key,
    libraryTitle: section.title,
  }))

  libraryItemsByKey.value = {
    ...libraryItemsByKey.value,
    [cacheKey]: items,
  }

  return items
}

function resolveSort(key: string): SortOption {
  return ALL_SORTS.find((option) => option.key === key) ?? LIBRARY_SORTS[0]
}

function sortParam() {
  const option = activeSort.value
  return option.field ? `${option.field}:${sortDir.value}` : ''
}

function sortItemsClient(items: PlexMediaItem[]) {
  const option = activeSort.value

  if (!option.field) {
    return items
  }

  const direction = sortDir.value === 'desc' ? -1 : 1

  return [...items].sort((a, b) => compareBySort(a, b, option) * direction)
}

function compareBySort(a: PlexMediaItem, b: PlexMediaItem, option: SortOption) {
  if (option.key === 'title') {
    return a.title.localeCompare(b.title)
  }

  return sortNumber(a, option) - sortNumber(b, option)
}

function sortNumber(item: PlexMediaItem, option: SortOption) {
  const value =
    option.key === 'added' ? item.addedAt : option.key === 'year' ? item.year : item.rating

  return Number(value) || 0
}

function setBrowseMode(mode: 'all' | 'collections') {
  exitCollection()

  if (browseMode.value === mode) {
    return
  }

  browseMode.value = mode

  if (mode === 'collections') {
    void loadCollections()
  }
}

async function loadCollections() {
  const sectionKey = selectedLibraryKey.value

  if (!sectionKey) {
    return
  }

  isLoadingCollections.value = true
  error.value = ''

  try {
    collections.value = await getCollections(sectionKey)
  } catch (err) {
    collections.value = []
    error.value = friendlyError(err)
  } finally {
    isLoadingCollections.value = false
  }
}

async function getCollections(sectionKey: string) {
  const cached = collectionsBySection.get(sectionKey)

  if (cached) {
    return cached
  }

  const items = await fetchCollections(connection.value, sectionKey)
  collectionsBySection.set(sectionKey, items)
  return items
}

async function openCollection(collection: PlexMediaItem) {
  // Default a freshly opened collection to its curated order.
  collectionSortKey.value = 'collection'
  collectionSortDir.value = 'asc'
  activeCollection.value = collection
  isLoadingCollectionItems.value = true
  error.value = ''

  try {
    collectionItems.value = await getCollectionItems(collection.ratingKey, sortParam())
  } catch (err) {
    collectionItems.value = []
    error.value = friendlyError(err)
  } finally {
    isLoadingCollectionItems.value = false
  }
}

async function getCollectionItems(ratingKey: string, sort: string) {
  const cacheKey = `${ratingKey}|${sort}`
  const cached = collectionItemsByKey.get(cacheKey)

  if (cached) {
    return cached
  }

  const items = await fetchCollectionChildren(connection.value, ratingKey, sort)
  collectionItemsByKey.set(cacheKey, items)
  return items
}

// Leave a drilled-in collection, returning to the collection list. The library
// sort is held separately, so there's nothing to restore here.
function exitCollection() {
  if (!activeCollection.value) {
    return
  }

  activeCollection.value = null
  collectionItems.value = []
}

function resetBrowseState() {
  browseMode.value = 'all'
  activeCollection.value = null
  collections.value = []
  collectionItems.value = []
  collectionSortKey.value = 'collection'
  collectionSortDir.value = 'asc'
}

function updateSort(key: string) {
  const option = resolveSort(key)

  if (inCollection.value) {
    collectionSortKey.value = option.key
    collectionSortDir.value = option.defaultDir
  } else {
    librarySortKey.value = option.key
    librarySortDir.value = option.defaultDir
    persistLibrarySort()
  }

  void applySortChange()
}

function toggleSortDir() {
  if (!activeSort.value.field) {
    return
  }

  if (inCollection.value) {
    collectionSortDir.value = collectionSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    librarySortDir.value = librarySortDir.value === 'asc' ? 'desc' : 'asc'
    persistLibrarySort()
  }

  void applySortChange()
}

function persistLibrarySort() {
  saveUiState({ sortKey: librarySortKey.value, sortDir: librarySortDir.value })
}

function updateGridSize(value: number) {
  gridColumnMin.value = value
  saveUiState({ gridSize: value })
}

async function applySortChange() {
  // Search results re-sort reactively via gridItems; only server-backed views
  // need a refetch.
  if (isSearching.value) {
    return
  }

  if (activeCollection.value) {
    isLoadingCollectionItems.value = true

    try {
      collectionItems.value = await getCollectionItems(activeCollection.value.ratingKey, sortParam())
    } finally {
      isLoadingCollectionItems.value = false
    }

    return
  }

  if (browseMode.value === 'all') {
    const section = libraries.value.find((library) => library.key === selectedLibraryKey.value)

    if (!section) {
      return
    }

    isLoadingLibrary.value = true

    try {
      mediaItems.value = await getLibraryItems(section, sortParam())
    } finally {
      isLoadingLibrary.value = false
    }
  }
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

async function playItem(item: PlexMediaItem, resume: boolean = shouldAutoResume(item)) {
  if (!nowPlaying.play(item)) {
    return
  }

  // Seed the player's start position from Plex's resume offset (or 0 for a fresh
  // start). The player consumes this when it attaches the new stream.
  playbackStartOffset.value = resume ? resumeSeconds(item) : 0
  playbackProgress.value = { currentTime: 0, duration: 0, paused: true }
  nextUpItem.value = await getNextUpItem(item)
  floatingPlayer.reset()
  playbackDecision.value = null
}

// Playing a specific item by hand exits shuffle; auto-advance keeps it on. An
// explicit `resume` overrides the default (used by the Resume/Restart choice).
function playItemManual(item: PlexMediaItem, resume?: boolean) {
  shuffleShowKey.value = null
  void playItem(item, resume)
}

async function shuffleShow(show: PlexMediaItem) {
  const groups = await getSeasonGroups(show.ratingKey)
  const episodes = groups.flatMap((group) => group.episodes)

  if (!episodes.length) {
    return
  }

  shuffleShowKey.value = show.ratingKey
  void playItem(pickRandomEpisode(episodes))
}

function stopPlayback() {
  // Clearing the now-playing item triggers the watcher above, which finalizes the
  // stopped item's timeline and refreshes its progress.
  nowPlaying.stop()
  playbackProgress.value = { currentTime: 0, duration: 0, paused: true }
  playbackStartOffset.value = 0
  nextUpItem.value = null
  shuffleShowKey.value = null
  playbackDecision.value = null
}

function restartPlaybackStream(reason: string) {
  // Resume the refreshed stream from the live position, not the original offset.
  playbackStartOffset.value = playbackProgress.value.currentTime

  if (!nowPlaying.refreshSession()) {
    return
  }

  playbackDecision.value = null
  addLog({
    level: 'info',
    message: 'Restarted Plex playback stream',
    detail: `Reason: ${reason}`,
  })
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

  if (item.type === 'episode' && shuffleShowKey.value && item.grandparentRatingKey === shuffleShowKey.value) {
    return getRandomEpisode(shuffleShowKey.value, item.ratingKey)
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

async function getRandomEpisode(showKey: string, excludeRatingKey?: string) {
  const groups = await getSeasonGroups(showKey)
  const episodes = groups.flatMap((group) => group.episodes)

  return episodes.length ? pickRandomEpisode(episodes, excludeRatingKey) : null
}

function pickRandomEpisode(episodes: PlexMediaItem[], excludeRatingKey?: string) {
  // Avoid an immediate repeat unless the show only has one episode.
  const pool =
    episodes.length > 1 && excludeRatingKey
      ? episodes.filter((episode) => episode.ratingKey !== excludeRatingKey)
      : episodes

  return pool[Math.floor(Math.random() * pool.length)]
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

const RESUME_PROMPT_THRESHOLD_SECONDS = 60

function resumeSeconds(item: PlexMediaItem) {
  return (Number(item.viewOffset) || 0) / 1000
}

function isItemWatched(item: PlexMediaItem) {
  if (item.type === 'show' || item.type === 'season') {
    const leaf = Number(item.leafCount) || 0
    const viewed = Number(item.viewedLeafCount) || 0

    return leaf > 0 && viewed >= leaf
  }

  return (Number(item.viewCount) || 0) > 0
}

// Default resume behavior when a play isn't an explicit Resume/Restart choice:
// pick up where you left off only if there's a meaningful offset and the item
// isn't already watched.
function shouldAutoResume(item: PlexMediaItem) {
  return resumeSeconds(item) > RESUME_PROMPT_THRESHOLD_SECONDS && !isItemWatched(item)
}

// Copy refreshed progress fields onto an in-memory copy of an item so resume
// bars and watched badges update without reloading the whole library.
function applyProgressFields(target: PlexMediaItem, source: PlexMediaItem) {
  target.viewOffset = source.viewOffset
  target.viewCount = source.viewCount
  target.lastViewedAt = source.lastViewedAt
  target.leafCount = source.leafCount
  target.viewedLeafCount = source.viewedLeafCount
}

function patchItemProgress(source: PlexMediaItem) {
  const visit = (item: PlexMediaItem) => {
    if (item.ratingKey === source.ratingKey) {
      applyProgressFields(item, source)
    }
  }

  mediaItems.value.forEach(visit)
  allMediaItems.value.forEach(visit)
  collectionItems.value.forEach(visit)
  onDeck.value.forEach(visit)
  Object.values(libraryItemsByKey.value).forEach((items) => items.forEach(visit))
  collectionItemsByKey.forEach((items) => items.forEach(visit))

  if (selectedItem.value) {
    visit(selectedItem.value)
  }

  const visitGroups = (groups: SeasonGroup[]) =>
    groups.forEach((group) => {
      visit(group.season)
      group.episodes.forEach(visit)
    })

  visitGroups(selectedShowSeasons.value)
  seasonGroupsByShowKey.forEach(visitGroups)
}

async function refreshItemProgress(ratingKey: string | null) {
  if (!ratingKey) {
    return
  }

  try {
    const fresh = await fetchItemMetadata(connection.value, ratingKey)

    if (fresh) {
      patchItemProgress(fresh)
    }
  } catch {
    // Best-effort; stale progress simply lingers until the next refresh.
  }
}

async function loadOnDeck() {
  const sectionKey = selectedLibraryKey.value

  if (!serverInfo.value || !sectionKey) {
    onDeck.value = []
    return
  }

  try {
    onDeck.value = await fetchOnDeck(connection.value, sectionKey)
  } catch {
    onDeck.value = []
  }
}

async function markItemWatched(item: PlexMediaItem) {
  try {
    await plexProgress.markWatched(item)
  } catch {
    return
  }

  await afterProgressMutation(item)
}

async function markItemUnwatched(item: PlexMediaItem) {
  try {
    await plexProgress.markUnwatched(item)
  } catch {
    return
  }

  await afterProgressMutation(item)
}

async function clearItemResume(item: PlexMediaItem) {
  try {
    await plexProgress.clearResume(item)
  } catch {
    return
  }

  await afterProgressMutation(item)
}

async function afterProgressMutation(item: PlexMediaItem) {
  // A show's episode badges live behind its children, so reload them when the
  // show's watched state changes and its detail view is open.
  if (item.type === 'show') {
    seasonGroupsByShowKey.delete(item.ratingKey)

    if (selectedItem.value?.ratingKey === item.ratingKey) {
      await loadShow(item)
    }
  }

  await refreshItemProgress(item.ratingKey)
  await loadOnDeck()
}

function requestDelete(item: PlexMediaItem) {
  deleteError.value = ''
  pendingDelete.value = item
}

function cancelDelete() {
  if (isDeleting.value) {
    return
  }

  pendingDelete.value = null
  deleteError.value = ''
}

async function confirmDelete() {
  const item = pendingDelete.value

  if (!item || isDeleting.value) {
    return
  }

  isDeleting.value = true
  deleteError.value = ''

  try {
    await deleteMediaItem(connection.value, item.ratingKey)
    removeDeletedItem(item)
    pendingDelete.value = null
  } catch (err) {
    deleteError.value = friendlyError(err)
  } finally {
    isDeleting.value = false
  }
}

// Surgically drop a just-deleted item from every in-memory collection so the UI
// reflects the deletion without a full reload. Works for movies, shows, seasons,
// and episodes — the Plex DELETE accepts any of their ratingKeys.
function removeDeletedItem(item: PlexMediaItem) {
  const ratingKey = item.ratingKey
  const without = <T extends { ratingKey: string }>(items: T[]) =>
    items.filter((candidate) => candidate.ratingKey !== ratingKey)

  mediaItems.value = without(mediaItems.value)
  allMediaItems.value = without(allMediaItems.value)
  onDeck.value = without(onDeck.value)
  collections.value = without(collections.value)
  collectionItems.value = without(collectionItems.value)
  libraryItemsByKey.value = Object.fromEntries(
    Object.entries(libraryItemsByKey.value).map(([key, items]) => [key, without(items)]),
  )
  collectionItemsByKey.forEach((items, key) => collectionItemsByKey.set(key, without(items)))

  // Drop a deleted season wholesale; drop a deleted episode from whichever season
  // still lists it. Applies to the open show and any cached show.
  const pruneGroups = (groups: SeasonGroup[]) =>
    groups
      .filter((group) => group.season.ratingKey !== ratingKey)
      .map((group) => ({ ...group, episodes: without(group.episodes) }))

  selectedShowSeasons.value = pruneGroups(selectedShowSeasons.value)
  seasonGroupsByShowKey.forEach((groups, key) => seasonGroupsByShowKey.set(key, pruneGroups(groups)))
  // If a whole show was deleted, forget its cached seasons entirely.
  seasonGroupsByShowKey.delete(ratingKey)

  // Stop playback if the thing being played was just deleted.
  if (nowPlaying.item.value?.ratingKey === ratingKey) {
    stopPlayback()
  }

  // Close the detail modal when its subject no longer exists.
  if (selectedItem.value?.ratingKey === ratingKey) {
    selectedItem.value = null
    selectedShowSeasons.value = []
  }
}

function updatePlaybackProgress(progress: PlaybackProgress) {
  playbackProgress.value = progress
  plexProgress.report(nowPlaying.item.value, progress)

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
      sortKey?: string
      sortDir?: SortDirection
      gridSize?: number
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
    :filtered-items="gridItems"
    :browse-mode="browseMode"
    :active-collection="activeCollection"
    :sort-options="sortOptions"
    :sort-key="sortKey"
    :sort-dir="sortDir"
    :can-toggle-sort-dir="canToggleSortDir"
    :show-sort-control="showSortControl"
    :grid-column-min="gridColumnMin"
    :is-searching="isSearching"
    :selected-item="selectedItem"
    :selected-thumb="selectedThumb"
    :selected-media="selectedMedia"
    :selected-part="selectedPart"
    :selected-is-playable="selectedIsPlayable"
    :is-selected-now-playing="isSelectedNowPlaying"
    :is-selected-shuffling="isSelectedShuffling"
    :selected-playback-mode="selectedPlaybackMode"
    :selected-show-seasons="selectedShowSeasons"
    :is-loading-library="isLoadingLibrary || isLoadingGlobalSearch || isLoadingCollections || isLoadingCollectionItems"
    :is-loading-show="isLoadingShow"
    :connection="connection"
    :now-playing-item="nowPlaying.item.value"
    :active-player-source="nowPlaying.activePlayerSource.value"
    :now-playing-playback-mode="nowPlaying.playbackMode.value"
    :now-playing-playback-note="nowPlaying.playbackNote.value"
    :play-request-id="nowPlaying.playRequestId.value"
    :start-offset-seconds="playbackStartOffset"
    :on-deck-items="onDeck"
    :next-up-item="nextUpItem"
    :next-up-countdown="nextUpRemainingSeconds"
    :show-next-up="shouldShowNextUp"
    :is-embedded-browser="isEmbeddedElectronBrowser"
    :external-browser-url="externalBrowserUrl"
    :is-player-full-size="floatingPlayer.isFullSize.value"
    :player-style="floatingPlayer.style.value"
    @select-library="selectedLibraryKey = $event"
    @update-query="query = $event"
    @update-browse-mode="setBrowseMode"
    @open-collection="openCollection"
    @close-collection="exitCollection"
    @update-sort="updateSort"
    @toggle-sort-dir="toggleSortDir"
    @update-grid-size="updateGridSize"
    @select-item="selectItem"
    @close-item="closeSelectedItem"
    @play-item="playItemManual"
    @mark-watched="markItemWatched"
    @mark-unwatched="markItemUnwatched"
    @clear-resume="clearItemResume"
    @delete-item="requestDelete"
    @shuffle="shuffleShow"
    @player-drag-start="floatingPlayer.startDrag"
    @player-resize-start="floatingPlayer.startResize"
    @player-full-size-toggle="floatingPlayer.toggleFullSize"
    @player-log="addLog"
    @player-media-size="floatingPlayer.fitToMedia"
    @player-progress="updatePlaybackProgress"
    @play-next-up="nextUpItem && playItem(nextUpItem)"
    @restart-stream="restartPlaybackStream"
    @stop-playback="stopPlayback"
  />

  <ChatBubble />
  <ChatPanel />

  <ConfirmDialog
    v-if="pendingDelete"
    :title="deleteDialogTitle"
    :message="deleteDialogMessage"
    :busy="isDeleting"
    :error-message="deleteError"
    confirm-label="Delete"
    @confirm="confirmDelete"
    @cancel="cancelDelete"
  />
</template>
