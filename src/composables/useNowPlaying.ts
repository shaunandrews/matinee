import { computed, ref, type Ref } from 'vue'
import {
  makePlexHlsTranscodeUrl,
  makePlexResourceUrl,
  type PlexConnection,
  type PlexMediaItem,
} from '../plex'
import { randomId } from '../utils/id'

const NOW_PLAYING_STORAGE_KEY = 'matinee.nowPlaying'

export function useNowPlaying(connection: Ref<PlexConnection>) {
  const item = ref<PlexMediaItem | null>(null)
  const sessionId = ref<string>(randomId())
  const playRequestId = ref(0)

  const media = computed(() => item.value?.media[0])
  const part = computed(() => media.value?.parts[0])
  const playbackNote = computed(() => getPlaybackNote(item.value))
  const playbackMode = computed<'direct' | 'transcode'>(() =>
    item.value && !['show', 'season'].includes(item.value.type) ? 'transcode' : 'direct',
  )
  const playableSource = computed(() => {
    const key = part.value?.key

    return key ? makePlexResourceUrl(connection.value, key) : ''
  })
  const transcodeSource = computed(() =>
    item.value ? makePlexHlsTranscodeUrl(connection.value, item.value, sessionId.value) : '',
  )
  const activePlayerSource = computed(() =>
    playbackMode.value === 'transcode' ? transcodeSource.value : playableSource.value,
  )

  function play(nextItem: PlexMediaItem) {
    if (nextItem.type === 'show' || nextItem.type === 'season') {
      return false
    }

    item.value = nextItem
    sessionId.value = randomId()
    playRequestId.value += 1
    save()
    return true
  }

  function stop() {
    item.value = null
    sessionStorage.removeItem(NOW_PLAYING_STORAGE_KEY)
  }

  function refreshSession() {
    if (!item.value) {
      return false
    }

    sessionId.value = randomId()
    playRequestId.value += 1
    save()
    return true
  }

  function restore() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(NOW_PLAYING_STORAGE_KEY) || 'null') as
        | {
            item?: PlexMediaItem
            sessionId?: string
          }
        | null

      if (saved?.item?.ratingKey) {
        item.value = saved.item
        sessionId.value = randomId()
      }
    } catch {
      sessionStorage.removeItem(NOW_PLAYING_STORAGE_KEY)
    }
  }

  function save() {
    if (!item.value) {
      sessionStorage.removeItem(NOW_PLAYING_STORAGE_KEY)
      return
    }

    sessionStorage.setItem(
      NOW_PLAYING_STORAGE_KEY,
      JSON.stringify({
        item: item.value,
      }),
    )
  }

  return {
    activePlayerSource,
    item,
    media,
    part,
    playbackMode,
    playbackNote,
    play,
    playRequestId,
    refreshSession,
    restore,
    save,
    sessionId,
    stop,
  }
}

function getPlaybackNote(item: PlexMediaItem | null) {
  const media = item?.media[0]
  const part = media?.parts[0]

  if (!item || !media || item.type === 'show' || item.type === 'season') {
    return ''
  }

  const warnings = []
  const container = media.container || part?.container
  const videoCodec = media.videoCodec
  const audioCodec = media.audioCodec

  if (container && !['mp4', 'm4v', 'mov'].includes(container.toLowerCase())) {
    warnings.push(`${container.toUpperCase()} source containers may require Plex transcoding`)
  }

  if (videoCodec && !['h264', 'avc1'].includes(videoCodec.toLowerCase())) {
    warnings.push(`${videoCodec.toUpperCase()} video may require Plex transcoding`)
  }

  if (audioCodec && !['aac', 'mp3'].includes(audioCodec.toLowerCase())) {
    warnings.push(`${audioCodec.toUpperCase()} audio may not play in this browser`)
  }

  return warnings.join('. ')
}
