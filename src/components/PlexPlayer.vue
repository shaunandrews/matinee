<script setup lang="ts">
import Hls from 'hls.js'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { PlexLogEntry } from '../plex'
import Button from './Button.vue'

type PlaybackMode = 'direct' | 'transcode'
type PlaybackPipeline = 'none' | 'direct' | 'hls-js' | 'native-hls'
type WebkitPresentationMode = 'inline' | 'fullscreen' | 'picture-in-picture'
type PictureInPictureDocument = Document & {
  pictureInPictureEnabled?: boolean
  pictureInPictureElement?: Element | null
  exitPictureInPicture?: () => Promise<void>
}
type PictureInPictureVideo = HTMLVideoElement & {
  requestPictureInPicture?: () => Promise<unknown>
  webkitPresentationMode?: WebkitPresentationMode
  webkitSetPresentationMode?: (mode: WebkitPresentationMode) => void
  webkitSupportsPresentationMode?: (mode: WebkitPresentationMode) => boolean
}

const PLAYER_STATE_KEY = 'matinee.playerState'

const props = defineProps<{
  source: string
  mode: PlaybackMode
  itemKey: string
  itemType: string
  title?: string
  playbackNote: string
  playRequestId: number
  nextUpTitle: string
  nextUpCountdown: number
  showNextUp: boolean
  embeddedBrowser: boolean
  externalBrowserUrl: string
}>()

const emit = defineEmits<{
  log: [entry: Omit<PlexLogEntry, 'id' | 'timestamp'>]
  dragStart: [event: PointerEvent]
  mediaSize: [size: { width: number; height: number }]
  progress: [progress: { currentTime: number; duration: number; paused: boolean }]
  playNextUp: []
}>()

const videoElement = ref<HTMLVideoElement | null>(null)
const videoError = ref('')
const isVideoReady = ref(false)
const canUsePictureInPicture = ref(false)
const isPictureInPicture = ref(false)
const shouldShowPlayer = computed(() => Boolean(props.source && props.itemType !== 'show'))

let hls: Hls | null = null
let attachedKey = ''
let restoredKey = ''
let playbackPipeline: PlaybackPipeline = 'none'
let nativeHlsFallbackAttempted = false

watch(
  () => [props.source, props.mode, props.itemKey, props.playRequestId] as const,
  async () => {
    await attachPlayer()
  },
  { flush: 'post', immediate: true },
)

onBeforeUnmount(() => {
  savePlaybackSnapshot()
  destroyPlayer()
})

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    savePlaybackSnapshot()
  })
}

async function attachPlayer() {
  await nextTick()

  const video = videoElement.value
  const nextKey = `${props.mode}:${props.source}:${props.itemKey}:${props.playRequestId}`
  const shouldAutoplay = props.playRequestId > 0

  if (!props.source || props.itemType === 'show') {
    savePlaybackSnapshot()
    destroyPlayer()
    attachedKey = ''
    isVideoReady.value = false
    syncPictureInPictureState()
    return
  }

  if (!video) {
    return
  }

  if (attachedKey === nextKey) {
    return
  }

  savePlaybackSnapshot()
  destroyPlayer()
  attachedKey = nextKey
  videoError.value = ''
  isVideoReady.value = false
  restoredKey = ''
  nativeHlsFallbackAttempted = false
  syncPictureInPictureState()

  if (props.mode === 'transcode') {
    if (Hls.isSupported()) {
      attachHlsJsPlayer(shouldAutoplay)
      return
    }

    if (canPlayNativeHls(video)) {
      playbackPipeline = 'native-hls'
      video.src = props.source
      restorePlaybackPosition(shouldAutoplay)
      return
    }

    videoError.value = 'This browser cannot play HLS streams.'
    return
  }

  playbackPipeline = 'direct'
  video.src = props.source
  restorePlaybackPosition(shouldAutoplay)
}

function attachHlsJsPlayer(shouldAutoplay: boolean) {
  const video = videoElement.value

  if (!video) {
    return
  }

  playbackPipeline = 'hls-js'
  hls?.destroy()
  hls = new Hls({
    enableWorker: true,
    lowLatencyMode: false,
    debug: false,
    defaultAudioCodec: 'mp4a.40.2',
  })

  emit('log', {
    level: 'info',
    message: 'Browser media support',
    detail: JSON.stringify(getMediaSupportSnapshot(), null, 2),
  })
  hls.on(Hls.Events.MEDIA_ATTACHED, () => {
    hls?.loadSource(props.source)
  })
  hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
    emit('log', {
      level: 'info',
      message: 'HLS manifest parsed',
      detail: `${data.levels.length} level(s); first level codecs: ${[
        data.levels[0]?.videoCodec,
        data.levels[0]?.audioCodec,
      ]
        .filter(Boolean)
        .join(', ') || 'not advertised'}`,
    })
    restorePlaybackPosition(shouldAutoplay)
  })
  hls.on(Hls.Events.FRAG_PARSING_INIT_SEGMENT, (_event, data) => {
    const tracks = (data as unknown as { tracks?: Record<string, Record<string, unknown>> }).tracks ?? {}

    emit('log', {
      level: 'info',
      message: 'HLS init segment parsed',
      detail: JSON.stringify(
        Object.fromEntries(
          Object.entries(tracks).map(([name, track]) => [
            name,
            {
              container: track.container,
              codec: track.codec,
              levelCodec: track.levelCodec,
              metadata: track.metadata,
            },
          ]),
        ),
        null,
        2,
      ),
    })
  })
  hls.on(Hls.Events.ERROR, (_event, data) => {
    const status = data.response?.code ? ` (${data.response.code})` : ''
    const responseText = data.response?.text ? ` ${data.response.text}` : ''
    const reason = 'reason' in data && data.reason ? ` ${data.reason}` : ''
    const networkUrl = data.networkDetails?.url ? `\nURL: ${data.networkDetails.url}` : ''
    const fatal = data.fatal ? ' Fatal error.' : ''

    if (data.fatal) {
      videoError.value = `HLS playback failed while ${data.type}: ${data.details}${status}.${reason}${fatal}${responseText}`
    }

    emit('log', {
      level: data.fatal ? 'error' : 'info',
      message: data.fatal
        ? `HLS ${data.type}: ${data.details}`
        : `HLS recovered ${data.type}: ${data.details}`,
      detail: [
        `Fatal: ${data.fatal}`,
        `Status: ${data.response?.code ?? 'n/a'}`,
        `Reason: ${reason.trim() || 'n/a'}`,
        `Mode: ${props.mode}`,
        `Source: ${props.source}`,
        networkUrl.trim(),
        responseText ? `Response: ${responseText}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    })
  })
  hls.attachMedia(video)
}

function canPlayNativeHls(video: HTMLVideoElement) {
  return Boolean(video.canPlayType('application/vnd.apple.mpegurl'))
}

function onVideoError(event: Event) {
  const video = event.target as HTMLVideoElement
  const code = video.error?.code
  const nativeMessage = video.error?.message

  if (
    props.mode === 'transcode' &&
    playbackPipeline === 'native-hls' &&
    !nativeHlsFallbackAttempted &&
    Hls.isSupported()
  ) {
    nativeHlsFallbackAttempted = true
    savePlaybackSnapshot()
    videoError.value = ''
    restoredKey = ''
    video.pause()
    video.removeAttribute('src')
    video.load()
    emit('log', {
      level: 'info',
      message: 'Retrying HLS playback with hls.js',
      detail: `Native HLS failed with media error ${code ?? 'unknown'}: ${nativeMessage || 'none'}`,
    })
    attachHlsJsPlayer(true)
    return
  }

  const message = code
    ? `Browser media error ${code}${nativeMessage ? `: ${nativeMessage}` : ''}`
    : 'Browser could not play this media.'

  videoError.value = props.playbackNote ? `${message}. ${props.playbackNote}.` : message
  emit('log', {
    level: 'error',
    message: 'Browser video element reported an error',
    detail: [
      `Mode: ${props.mode}`,
      `Source: ${props.source}`,
      `Code: ${code ?? 'unknown'}`,
      `Message: ${nativeMessage || 'none'}`,
    ].join('\n'),
  })
}

function onLoadedMetadata() {
  isVideoReady.value = true
  syncPictureInPictureState()
  restorePlaybackPosition()
  emitProgress()

  if (videoElement.value?.videoWidth && videoElement.value.videoHeight) {
    emit('mediaSize', {
      width: videoElement.value.videoWidth,
      height: videoElement.value.videoHeight,
    })
  }
}

function emitProgress() {
  const video = videoElement.value

  if (!video) {
    return
  }

  emit('progress', {
    currentTime: video.currentTime,
    duration: video.duration,
    paused: video.paused,
  })
}

async function togglePictureInPicture() {
  const video = videoElement.value as PictureInPictureVideo | null

  if (!video) {
    return
  }

  try {
    if (isCurrentVideoInPictureInPicture()) {
      await exitPictureInPicture(video)
    } else if (canUseStandardPictureInPicture(video)) {
      await video.requestPictureInPicture?.()
    } else if (canUseWebkitPictureInPicture(video)) {
      video.webkitSetPresentationMode?.('picture-in-picture')
    }

    syncPictureInPictureState()
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unknown Picture in Picture error.'

    videoError.value = 'Picture in Picture is not available for this video yet.'
    emit('log', {
      level: 'error',
      message: 'Picture in Picture failed',
      detail,
    })
  }
}

async function exitPictureInPicture(video = videoElement.value as PictureInPictureVideo | null) {
  if (!video) {
    return
  }

  const pipDocument = document as PictureInPictureDocument

  if (pipDocument.pictureInPictureElement === video && pipDocument.exitPictureInPicture) {
    await pipDocument.exitPictureInPicture()
    return
  }

  if (video.webkitPresentationMode === 'picture-in-picture') {
    video.webkitSetPresentationMode?.('inline')
  }
}

function syncPictureInPictureState() {
  const video = videoElement.value as PictureInPictureVideo | null

  canUsePictureInPicture.value = Boolean(
    video && (canUseStandardPictureInPicture(video) || canUseWebkitPictureInPicture(video)),
  )
  isPictureInPicture.value = isCurrentVideoInPictureInPicture()
}

function isCurrentVideoInPictureInPicture() {
  const video = videoElement.value as PictureInPictureVideo | null
  const pipDocument = document as PictureInPictureDocument

  return Boolean(
    video &&
      (pipDocument.pictureInPictureElement === video ||
        video.webkitPresentationMode === 'picture-in-picture'),
  )
}

function canUseStandardPictureInPicture(video: PictureInPictureVideo) {
  const pipDocument = document as PictureInPictureDocument

  return Boolean(pipDocument.pictureInPictureEnabled && video.requestPictureInPicture)
}

function canUseWebkitPictureInPicture(video: PictureInPictureVideo) {
  return Boolean(
    video.webkitSupportsPresentationMode?.('picture-in-picture') &&
      video.webkitSetPresentationMode,
  )
}

function destroyPlayer() {
  if (hls) {
    hls.destroy()
    hls = null
  }

  const video = videoElement.value
  if (video) {
    void exitPictureInPicture(video)
    video.pause()
    video.removeAttribute('src')
    video.load()
  }

  playbackPipeline = 'none'
  isVideoReady.value = false
  syncPictureInPictureState()
}

function savePlaybackSnapshot() {
  const video = videoElement.value

  if (!video || !props.itemKey || Number.isNaN(video.currentTime)) {
    return
  }

  sessionStorage.setItem(
    PLAYER_STATE_KEY,
    JSON.stringify({
      itemKey: props.itemKey,
      source: props.source,
      mode: props.mode,
      currentTime: video.currentTime,
      paused: video.paused,
      updatedAt: Date.now(),
    }),
  )
}

function restorePlaybackPosition(shouldAutoplay = false) {
  const video = videoElement.value
  const state = readPlaybackState()
  const key = `${props.itemKey}:${props.source}`

  if (!video || restoredKey === key) {
    return
  }

  const restore = () => {
    if (state?.itemKey === props.itemKey && state.currentTime > 1 && Number.isFinite(video.duration)) {
      video.currentTime = Math.min(state.currentTime, Math.max(video.duration - 2, 0))
    }

    if (shouldAutoplay || (state?.itemKey === props.itemKey && !state.paused)) {
      void video.play().catch(() => undefined)
    }

    restoredKey = key
  }

  if (video.readyState >= 1) {
    restore()
  } else {
    video.addEventListener('loadedmetadata', restore, { once: true })
  }
}

function readPlaybackState() {
  try {
    return JSON.parse(sessionStorage.getItem(PLAYER_STATE_KEY) || 'null') as
      | {
          itemKey: string
          source: string
          mode: PlaybackMode
          currentTime: number
          paused: boolean
          updatedAt: number
        }
      | null
  } catch {
    return null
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
</script>

<template>
  <p v-if="embeddedBrowser" class="error playback-error p-m mb-l">
    This embedded Electron browser is rejecting Plex's AAC audio decoder init. Use this same local app in Chrome or Safari:
    <a :href="externalBrowserUrl" target="_blank" rel="noreferrer">{{ externalBrowserUrl }}</a>
  </p>
  <p v-if="videoError && playbackNote" class="playback-note p-m">
    Auto selected {{ mode }} playback. {{ playbackNote }}.
  </p>
  <p v-if="videoError" class="error playback-error p-m mb-l">{{ videoError }}</p>
  <div v-if="shouldShowPlayer" class="player-shell grid h-full min-h-0 overflow-hidden rounded-inherit">
    <video
      ref="videoElement"
      class="player block w-full h-full min-h-0"
      controls
      playsinline
      preload="metadata"
      @enterpictureinpicture="syncPictureInPictureState"
      @error="onVideoError"
      @leavepictureinpicture="syncPictureInPictureState"
      @loadedmetadata="onLoadedMetadata"
      @pause="savePlaybackSnapshot(); emitProgress()"
      @play="emitProgress"
      @timeupdate="savePlaybackSnapshot(); emitProgress()"
      @webkitpresentationmodechanged="syncPictureInPictureState"
    />

    <div class="player-bar hstack items-center gap-s min-w-0 p-s">
      <h2 v-if="title" class="player-title flex-1 min-w-0 mb-0 overflow-hidden whitespace-nowrap" @pointerdown="emit('dragStart', $event)">
        {{ title }}
      </h2>

      <div class="player-actions hstack flex-none flex-nowrap gap-xs justify-end">
        <slot name="actions" />

        <Button
          v-if="canUsePictureInPicture"
          class="px-s py-xs"
          type="button"
          :disabled="!isVideoReady"
          @click="togglePictureInPicture"
        >
          {{ isPictureInPicture ? 'Exit PiP' : 'PiP' }}
        </Button>
      </div>
    </div>

    <div v-if="showNextUp && nextUpTitle" class="next-up hstack items-center gap-s justify-between min-w-0 p-s" aria-live="polite">
      <div class="next-up-copy grid gap-2xs min-w-0">
        <small>Next up in {{ nextUpCountdown }}s</small>
        <strong class="overflow-hidden whitespace-nowrap">{{ nextUpTitle }}</strong>
      </div>

      <Button class="px-s py-xs" type="button" @click="emit('playNextUp')">Play now</Button>
    </div>
  </div>
  <p v-else class="hint">No playable media part was returned for this item.</p>
</template>

<style scoped>
.playback-note,
.playback-error,
.player-shell,
.hint {
  grid-column: 1 / -1;
}

.playback-note {
  border: 1px solid var(--color-chrome-border);
}

.error {
  border: 1px solid var(--color-chrome-border);
  color: var(--color-chrome-fg);
}

.hint {
  color: var(--color-chrome-fg-muted);
}

.player-shell {
  grid-template-rows: minmax(0, 1fr) auto auto;
  background: #000;
}

.next-up {
  border-top: 1px solid var(--color-chrome-border);
  background: var(--color-chrome-bg);
}

.next-up-copy small {
  color: var(--color-chrome-fg-muted);
  font-size: var(--font-size-2xs);
}

.next-up-copy strong {
  font-size: var(--font-size-sm);
  text-overflow: ellipsis;
}

.next-up :deep(.button) {
  flex: 0 0 auto;
  padding: var(--space-2xs) var(--space-s);
  font-size: var(--font-size-2xs);
  white-space: nowrap;
}

.player-bar {
  background: var(--color-chrome-bg);
}

.player-title {
  font-size: var(--font-size-sm);
  font-weight: 600;
  line-height: 1.2;
  text-overflow: ellipsis;
  cursor: move;
  user-select: none;
  touch-action: none;
}

.player-actions :deep(.button) {
  padding: var(--space-2xs) var(--space-s);
  font-size: var(--font-size-2xs);
  line-height: 1.2;
  white-space: nowrap;
}

.player {
  max-height: 70svh;
  object-fit: contain;
  background: #000;
}
</style>
