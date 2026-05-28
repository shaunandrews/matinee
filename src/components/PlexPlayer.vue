<script setup lang="ts">
import Hls from 'hls.js'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { PlexLogEntry } from '../plex'
import Button from './Button.vue'

type PlaybackMode = 'direct' | 'transcode'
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
  embeddedBrowser: boolean
  externalBrowserUrl: string
}>()

const emit = defineEmits<{
  log: [entry: Omit<PlexLogEntry, 'id' | 'timestamp'>]
  dragStart: [event: PointerEvent]
  mediaSize: [size: { width: number; height: number }]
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

watch(
  () => [props.source, props.mode, props.itemKey] as const,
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
  const nextKey = `${props.mode}:${props.source}:${props.itemKey}`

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
  syncPictureInPictureState()

  if (props.mode === 'transcode') {
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = props.source
      restorePlaybackPosition()
      return
    }

    if (!Hls.isSupported()) {
      videoError.value = 'This browser cannot play HLS streams.'
      return
    }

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
      restorePlaybackPosition()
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

      videoError.value = `HLS playback failed while ${data.type}: ${data.details}${status}.${reason}${fatal}${responseText}`
      emit('log', {
        level: data.fatal ? 'error' : 'info',
        message: `HLS ${data.type}: ${data.details}`,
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
    return
  }

  video.src = props.source
  restorePlaybackPosition()
}

function onVideoError(event: Event) {
  const video = event.target as HTMLVideoElement
  const code = video.error?.code
  const nativeMessage = video.error?.message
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

  if (videoElement.value?.videoWidth && videoElement.value.videoHeight) {
    emit('mediaSize', {
      width: videoElement.value.videoWidth,
      height: videoElement.value.videoHeight,
    })
  }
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

function restorePlaybackPosition() {
  const video = videoElement.value
  const state = readPlaybackState()
  const key = `${props.itemKey}:${props.source}`

  if (!video || !state || restoredKey === key || state.itemKey !== props.itemKey) {
    return
  }

  const restore = () => {
    if (state.currentTime > 1 && Number.isFinite(video.duration)) {
      video.currentTime = Math.min(state.currentTime, Math.max(video.duration - 2, 0))
    }

    if (!state.paused) {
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
  <p v-if="embeddedBrowser" class="error playback-error">
    This embedded Electron browser is rejecting Plex's AAC audio decoder init. Use this same local app in Chrome or Safari:
    <a :href="externalBrowserUrl" target="_blank" rel="noreferrer">{{ externalBrowserUrl }}</a>
  </p>
  <p v-if="videoError && playbackNote" class="playback-note">
    Auto selected {{ mode }} playback. {{ playbackNote }}.
  </p>
  <p v-if="videoError" class="error playback-error">{{ videoError }}</p>
  <div v-if="shouldShowPlayer" class="player-shell">
    <video
      ref="videoElement"
      class="player"
      controls
      playsinline
      preload="metadata"
      @enterpictureinpicture="syncPictureInPictureState"
      @error="onVideoError"
      @leavepictureinpicture="syncPictureInPictureState"
      @loadedmetadata="onLoadedMetadata"
      @pause="savePlaybackSnapshot"
      @timeupdate="savePlaybackSnapshot"
      @webkitpresentationmodechanged="syncPictureInPictureState"
    />

    <div class="player-bar">
      <h2 v-if="title" class="player-title" @pointerdown="emit('dragStart', $event)">
        {{ title }}
      </h2>

      <div class="player-actions">
        <slot name="actions" />

        <Button
          v-if="canUsePictureInPicture"
          type="button"
          :disabled="!isVideoReady"
          @click="togglePictureInPicture"
        >
          {{ isPictureInPicture ? 'Exit PiP' : 'PiP' }}
        </Button>
      </div>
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
  border: 1px solid var(--color-border);
  padding: var(--space-m);
}

.playback-error {
  margin-bottom: var(--space-l);
}

.error {
  border: 1px solid var(--color-danger-border);
  padding: var(--space-m);
  color: var(--color-danger-text);
}

.hint {
  color: var(--color-muted);
}

.player-shell {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  border-radius: inherit;
  background: var(--color-black);
}

.player-bar {
  display: flex;
  align-items: center;
  gap: var(--space-s);
  min-width: 0;
  padding: var(--space-s);
  background: var(--color-surface);
}

.player-title {
  overflow: hidden;
  flex: 1 1 auto;
  min-width: 0;
  margin-bottom: 0;
  font-size: var(--font-size-sm);
  font-weight: 600;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: move;
  user-select: none;
  touch-action: none;
}

.player-actions {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: nowrap;
  gap: var(--space-xs);
  justify-content: flex-end;
}

.player-actions :deep(.button) {
  padding: var(--space-2xs) var(--space-s);
  font-size: var(--font-size-2xs);
  line-height: 1.2;
  white-space: nowrap;
}

.player {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 0;
  max-height: 70svh;
  object-fit: contain;
  background: var(--color-black);
}
</style>
