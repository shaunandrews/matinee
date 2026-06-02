import type { PlexMediaItem } from '../plex'

// An item counts as watched when it has at least one complete play. Shows and
// seasons instead track watched episodes (viewedLeafCount) against their total.
export function isWatched(item: PlexMediaItem) {
  if (item.type === 'show' || item.type === 'season') {
    const leaf = Number(item.leafCount) || 0
    const viewed = Number(item.viewedLeafCount) || 0

    return leaf > 0 && viewed >= leaf
  }

  return (Number(item.viewCount) || 0) > 0
}

// Fraction of the item watched, for resume bars. Zero means no bar: no offset,
// fully watched, or a container without a duration (e.g. a collection).
export function resumeFraction(item: PlexMediaItem) {
  if (isWatched(item)) {
    return 0
  }

  const offset = Number(item.viewOffset) || 0
  const duration = Number(item.duration) || 0

  if (!offset || !duration) {
    return 0
  }

  return Math.min(offset / duration, 1)
}

export function formatDuration(duration?: string) {
  if (!duration) {
    return ''
  }

  const minutes = Math.round(Number(duration) / 60000)
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60

  return hours ? `${hours}h ${remainder}m` : `${minutes}m`
}

// A clock-style timecode (e.g. 34:12 or 1:34:12) for resume labels, from a
// millisecond offset.
export function formatTimecode(offsetMs?: number | string) {
  const totalSeconds = Math.floor((Number(offsetMs) || 0) / 1000)

  if (totalSeconds <= 0) {
    return '0:00'
  }

  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const paddedSeconds = String(seconds).padStart(2, '0')

  if (hours) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${paddedSeconds}`
  }

  return `${minutes}:${paddedSeconds}`
}
