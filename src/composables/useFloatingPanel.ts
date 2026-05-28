import { computed, onBeforeUnmount, ref } from 'vue'

type PanelPosition = {
  x: number
  y: number
}

type PanelSize = {
  width: number
  height: number
}

type DragState = {
  startX: number
  startY: number
  originX: number
  originY: number
  width: number
  height: number
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se'

export function useFloatingPanel() {
  const position = ref<PanelPosition | null>(null)
  const size = ref<PanelSize | null>(null)
  const isFullSize = ref(false)
  const restoreState = ref<{ position: PanelPosition | null; size: PanelSize | null } | null>(null)

  let drag: DragState | null = null
  let resize: (DragState & { corner: ResizeCorner }) | null = null

  const style = computed(() => {
    if (isFullSize.value) {
      return {
        left: '0',
        top: '0',
        width: '100vw',
        height: '100svh',
      }
    }

    if (!position.value && !size.value) {
      return {}
    }

    return {
      left: position.value ? `${position.value.x}px` : undefined,
      top: position.value ? `${position.value.y}px` : undefined,
      width: size.value ? `${size.value.width}px` : undefined,
      height: size.value ? `${size.value.height}px` : undefined,
    }
  })

  function reset() {
    size.value = null
    isFullSize.value = false
    restoreState.value = null
  }

  function toggleFullSize() {
    if (isFullSize.value) {
      position.value = restoreState.value?.position ?? position.value
      size.value = restoreState.value?.size ?? size.value
      restoreState.value = null
      isFullSize.value = false
      return
    }

    restoreState.value = {
      position: position.value ? { ...position.value } : null,
      size: size.value ? { ...size.value } : null,
    }
    isFullSize.value = true
  }

  function fitToMedia(mediaSize: PanelSize) {
    if (!mediaSize.width || !mediaSize.height || isFullSize.value) {
      return
    }

    const margin = 16
    const chromeWidth = 18
    const chromeHeight = 46
    const aspectRatio = mediaSize.width / mediaSize.height
    const maxPanelWidth = Math.min(window.innerWidth - margin * 2, 640)
    const maxPanelHeight = Math.min(window.innerHeight - margin * 2, window.innerHeight * 0.72)
    const preferredVideoWidth = aspectRatio >= 1 ? 560 : 360
    let videoWidth = Math.min(maxPanelWidth - chromeWidth, preferredVideoWidth)
    let videoHeight = videoWidth / aspectRatio

    if (videoHeight + chromeHeight > maxPanelHeight) {
      videoHeight = maxPanelHeight - chromeHeight
      videoWidth = videoHeight * aspectRatio
    }

    size.value = {
      width: Math.round(videoWidth + chromeWidth),
      height: Math.round(videoHeight + chromeHeight),
    }

    if (position.value) {
      position.value = {
        x: clamp(position.value.x, 0, Math.max(0, window.innerWidth - size.value.width)),
        y: clamp(position.value.y, 0, Math.max(0, window.innerHeight - size.value.height)),
      }
    }
  }

  function startDrag(event: PointerEvent) {
    if (event.button !== 0 || isFullSize.value) {
      return
    }

    const player = (event.currentTarget as HTMLElement).closest('.now-playing')

    if (!(player instanceof HTMLElement)) {
      return
    }

    const rect = player.getBoundingClientRect()

    position.value = { x: rect.left, y: rect.top }
    size.value = { width: rect.width, height: rect.height }
    drag = {
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', endDrag, { once: true })
    window.addEventListener('pointercancel', endDrag, { once: true })
    event.preventDefault()
  }

  function startResize(corner: ResizeCorner, event: PointerEvent) {
    if (event.button !== 0 || isFullSize.value) {
      return
    }

    const player = (event.currentTarget as HTMLElement).closest('.now-playing')

    if (!(player instanceof HTMLElement)) {
      return
    }

    const rect = player.getBoundingClientRect()

    position.value = { x: rect.left, y: rect.top }
    size.value = { width: rect.width, height: rect.height }
    resize = {
      corner,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
    }

    window.addEventListener('pointermove', resizeMove)
    window.addEventListener('pointerup', endResize, { once: true })
    window.addEventListener('pointercancel', endResize, { once: true })
    event.preventDefault()
  }

  function move(event: PointerEvent) {
    if (!drag) {
      return
    }

    position.value = {
      x: clamp(drag.originX + event.clientX - drag.startX, 0, Math.max(0, window.innerWidth - drag.width)),
      y: clamp(drag.originY + event.clientY - drag.startY, 0, Math.max(0, window.innerHeight - drag.height)),
    }
  }

  function resizeMove(event: PointerEvent) {
    if (!resize) {
      return
    }

    const minWidth = 288
    const minHeight = 176
    const deltaX = event.clientX - resize.startX
    const deltaY = event.clientY - resize.startY
    const movesLeft = resize.corner.includes('w')
    const movesTop = resize.corner.includes('n')
    let nextX = movesLeft ? resize.originX + deltaX : resize.originX
    let nextY = movesTop ? resize.originY + deltaY : resize.originY
    let nextWidth = resize.width + (movesLeft ? -deltaX : deltaX)
    let nextHeight = resize.height + (movesTop ? -deltaY : deltaY)

    if (nextWidth < minWidth) {
      if (movesLeft) {
        nextX -= minWidth - nextWidth
      }
      nextWidth = minWidth
    }

    if (nextHeight < minHeight) {
      if (movesTop) {
        nextY -= minHeight - nextHeight
      }
      nextHeight = minHeight
    }

    nextX = clamp(nextX, 0, Math.max(0, window.innerWidth - minWidth))
    nextY = clamp(nextY, 0, Math.max(0, window.innerHeight - minHeight))
    nextWidth = clamp(nextWidth, minWidth, window.innerWidth - nextX)
    nextHeight = clamp(nextHeight, minHeight, window.innerHeight - nextY)

    position.value = { x: nextX, y: nextY }
    size.value = { width: nextWidth, height: nextHeight }
  }

  function endDrag() {
    drag = null
    window.removeEventListener('pointermove', move)
  }

  function endResize() {
    resize = null
    window.removeEventListener('pointermove', resizeMove)
  }

  onBeforeUnmount(() => {
    endDrag()
    endResize()
  })

  return {
    fitToMedia,
    isFullSize,
    reset,
    startDrag,
    startResize,
    style,
    toggleFullSize,
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}
