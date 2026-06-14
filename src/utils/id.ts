// A random session identifier that works in any browsing context.
//
// crypto.randomUUID() only exists in *secure contexts* (https or localhost), so
// it throws when Matinee is opened over plain http on the LAN (e.g. from a
// phone at http://<mac>.local:3111) — which crashes app startup and leaves a
// blank screen. crypto.getRandomValues() IS available in insecure contexts, so
// fall back to it, and finally to Math.random. Plex only needs an opaque,
// unique-enough transcode session id, so this is not security-sensitive.
export function randomId(): string {
  const cryptoApi = globalThis.crypto

  if (cryptoApi?.randomUUID) {
    return cryptoApi.randomUUID()
  }

  if (cryptoApi?.getRandomValues) {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
    // Set the RFC 4122 version (4) and variant bits, then format as a UUID.
    bytes[6] = (bytes[6] & 0x0f) | 0x40
    bytes[8] = (bytes[8] & 0x3f) | 0x80
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'))

    return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex
      .slice(8, 10)
      .join('')}-${hex.slice(10, 16).join('')}`
  }

  return `id-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`
}
