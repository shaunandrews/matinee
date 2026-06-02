import type { Ref } from 'vue'
import {
  reportTimeline,
  scrobble,
  unscrobble,
  type PlexConnection,
  type PlexMediaItem,
  type TimelineState,
} from '../plex'

export type PlaybackProgress = {
  currentTime: number
  duration: number
  paused: boolean
}

// Official Plex clients report a timeline roughly every 10s plus on every state
// change. We mirror that: steady-state throttling keeps traffic low while
// transitions (play/pause/seek/stop) report immediately so resume points stay
// accurate.
const REPORT_INTERVAL_MS = 10_000
// A jump larger than this between consecutive progress ticks (which fire several
// times a second) is a seek, not normal playback advance, and warrants an
// immediate report.
const SEEK_THRESHOLD_SECONDS = 5
// Plex's own default "watched" point. Crossing it scrobbles the item once so the
// watched badge is crisp rather than waiting on the server's own heuristic.
const WATCHED_THRESHOLD = 0.9

function isTrackable(item: PlexMediaItem) {
  return item.type !== 'show' && item.type !== 'season'
}

// Decide whether a progress tick warrants a timeline report. Pure so the cadence
// rules can be reasoned about (and tested) in isolation.
export function shouldReport(input: {
  now: number
  lastReportedAt: number
  state: TimelineState
  lastState: TimelineState
  currentTime: number
  lastTime: number
}): boolean {
  if (input.state !== input.lastState) {
    return true
  }

  if (Math.abs(input.currentTime - input.lastTime) > SEEK_THRESHOLD_SECONDS) {
    return true
  }

  return input.now - input.lastReportedAt >= REPORT_INTERVAL_MS
}

export function isWatchedThresholdReached(currentTime: number, duration: number): boolean {
  return duration > 0 && currentTime / duration >= WATCHED_THRESHOLD
}

export function usePlexProgress(connection: Ref<PlexConnection>) {
  let trackedRatingKey = ''
  let lastReportedAt = 0
  let lastState: TimelineState = 'stopped'
  let lastTime = 0
  let lastDuration = 0
  const scrobbledKeys = new Set<string>()

  function send(ratingKey: string, state: TimelineState, timeSeconds: number, durationSeconds: number) {
    void reportTimeline(connection.value, {
      ratingKey,
      state,
      timeMs: timeSeconds * 1000,
      durationMs: durationSeconds * 1000,
    }).catch(() => undefined)
  }

  // Called for every progress event bubbling up from the player.
  function report(item: PlexMediaItem | null, progress: PlaybackProgress) {
    if (!item || !isTrackable(item) || !Number.isFinite(progress.duration) || progress.duration <= 0) {
      return
    }

    const ratingKey = item.ratingKey

    if (ratingKey !== trackedRatingKey) {
      trackedRatingKey = ratingKey
      lastReportedAt = 0
      lastState = 'stopped'
      lastTime = progress.currentTime
    }

    const state: TimelineState = progress.paused ? 'paused' : 'playing'
    const now = Date.now()

    if (!scrobbledKeys.has(ratingKey) && isWatchedThresholdReached(progress.currentTime, progress.duration)) {
      scrobbledKeys.add(ratingKey)
      void scrobble(connection.value, ratingKey).catch(() => undefined)
    }

    const willReport = shouldReport({
      now,
      lastReportedAt,
      state,
      lastState,
      currentTime: progress.currentTime,
      lastTime,
    })

    lastTime = progress.currentTime
    lastDuration = progress.duration

    if (!willReport) {
      return
    }

    lastState = state
    lastReportedAt = now
    send(ratingKey, state, progress.currentTime, progress.duration)
  }

  // Finalize the currently tracked item with a `stopped` timeline so Plex pins
  // the resume offset. Returns the rating key that was stopped, so the caller can
  // refresh that item's progress in the UI.
  function reportStop(): string | null {
    if (!trackedRatingKey) {
      return null
    }

    const ratingKey = trackedRatingKey
    const time = lastTime
    const duration = lastDuration

    trackedRatingKey = ''
    lastReportedAt = 0
    lastState = 'stopped'

    // If we already scrobbled this item at the watched threshold, Plex has
    // cleared its resume offset — a late `stopped` timeline near the end would
    // only risk reintroducing one, so skip it.
    if (duration > 0 && !scrobbledKeys.has(ratingKey)) {
      send(ratingKey, 'stopped', time, duration)
    }

    return ratingKey
  }

  async function markWatched(item: PlexMediaItem): Promise<void> {
    await scrobble(connection.value, item.ratingKey)
    scrobbledKeys.add(item.ratingKey)
  }

  async function markUnwatched(item: PlexMediaItem): Promise<void> {
    await unscrobble(connection.value, item.ratingKey)
    scrobbledKeys.delete(item.ratingKey)
  }

  // Clearing a resume point is `unscrobble` in Plex: it removes the offset (and
  // marks the item unwatched), dropping it from Continue Watching.
  async function clearResume(item: PlexMediaItem): Promise<void> {
    await unscrobble(connection.value, item.ratingKey)
    scrobbledKeys.delete(item.ratingKey)
  }

  return {
    report,
    reportStop,
    markWatched,
    markUnwatched,
    clearResume,
  }
}
