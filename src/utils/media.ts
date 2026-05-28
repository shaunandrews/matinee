export function formatDuration(duration?: string) {
  if (!duration) {
    return ''
  }

  const minutes = Math.round(Number(duration) / 60000)
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60

  return hours ? `${hours}h ${remainder}m` : `${minutes}m`
}
