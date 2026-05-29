import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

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

const DEFAULT_MARGIN = 16
const MIN_WIDTH = 288
const MIN_HEIGHT = 176

export function useFloatingPanel() {
  const position = ref<PanelPosition | null>(null)
  const size = ref<PanelSize | null>(null)
  const isFullSize = ref(false)
  const restoreState = ref<{ position: PanelPosition | null; size: PanelSize | null } | null>(null)

  let drag: DragState | null = null
  let resize: (DragState & { corner: ResizeCorner }) | null = null
  let viewportFrame = 0

  const style = computed(() => {
    if (isFullSize.value) {
      return {
        left: '0',
        top: '0',
        right: 'auto',
        bottom: 'auto',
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
      right: position.value ? 'auto' : undefined,
      bottom: position.value ? 'auto' : undefined,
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

    const chromeWidth = 18
    const chromeHeight = 46
    const aspectRatio = mediaSize.width / mediaSize.height
    const viewport = getViewportSize()
    const maxPanelWidth = Math.min(viewport.width - DEFAULT_MARGIN * 2, 640)
    const maxPanelHeight = Math.min(
      viewport.height - DEFAULT_MARGIN * 2,
      viewport.height * 0.72,
    )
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
        x: clamp(position.value.x, 0, Math.max(0, viewport.width - size.value.width)),
        y: clamp(position.value.y, 0, Math.max(0, viewport.height - size.value.height)),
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
      x: clamp(
        drag.originX + event.clientX - drag.startX,
        0,
        Math.max(0, getViewportSize().width - drag.width),
      ),
      y: clamp(
        drag.originY + event.clientY - drag.startY,
        0,
        Math.max(0, getViewportSize().height - drag.height),
      ),
    }
  }

  function resizeMove(event: PointerEvent) {
    if (!resize) {
      return
    }

    const viewport = getViewportSize()
    const deltaX = event.clientX - resize.startX
    const deltaY = event.clientY - resize.startY
    const movesLeft = resize.corner.includes('w')
    const movesTop = resize.corner.includes('n')
    let nextX = movesLeft ? resize.originX + deltaX : resize.originX
    let nextY = movesTop ? resize.originY + deltaY : resize.originY
    let nextWidth = resize.width + (movesLeft ? -deltaX : deltaX)
    let nextHeight = resize.height + (movesTop ? -deltaY : deltaY)

    if (nextWidth < MIN_WIDTH) {
      if (movesLeft) {
        nextX -= MIN_WIDTH - nextWidth
      }
      nextWidth = MIN_WIDTH
    }

    if (nextHeight < MIN_HEIGHT) {
      if (movesTop) {
        nextY -= MIN_HEIGHT - nextHeight
      }
      nextHeight = MIN_HEIGHT
    }

    nextX = clamp(nextX, 0, Math.max(0, viewport.width - MIN_WIDTH))
    nextY = clamp(nextY, 0, Math.max(0, viewport.height - MIN_HEIGHT))
    nextWidth = clamp(nextWidth, MIN_WIDTH, viewport.width - nextX)
    nextHeight = clamp(nextHeight, MIN_HEIGHT, viewport.height - nextY)

    position.value = { x: nextX, y: nextY }
    size.value = { width: nextWidth, height: nextHeight }
  }

  function scheduleViewportFit() {
    if (viewportFrame) {
      return
    }

    viewportFrame = requestAnimationFrame(() => {
      viewportFrame = 0
      fitToViewport()
    })
  }

  function fitToViewport() {
    if (isFullSize.value) {
      return
    }

    const viewport = getViewportSize()
    const nextSize = size.value
      ? {
          width: clamp(size.value.width, Math.min(MIN_WIDTH, viewport.width), viewport.width),
          height: clamp(size.value.height, Math.min(MIN_HEIGHT, viewport.height), viewport.height),
        }
      : null

    if (nextSize && (nextSize.width !== size.value?.width || nextSize.height !== size.value?.height)) {
      size.value = nextSize
    }

    if (!position.value) {
      return
    }

    const panelWidth = nextSize?.width ?? MIN_WIDTH
    const panelHeight = nextSize?.height ?? MIN_HEIGHT
    const nextPosition = {
      x: clamp(position.value.x, 0, Math.max(0, viewport.width - panelWidth)),
      y: clamp(position.value.y, 0, Math.max(0, viewport.height - panelHeight)),
    }

    if (nextPosition.x !== position.value.x || nextPosition.y !== position.value.y) {
      position.value = nextPosition
    }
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
    window.removeEventListener('resize', scheduleViewportFit)
    window.visualViewport?.removeEventListener('resize', scheduleViewportFit)
    cancelAnimationFrame(viewportFrame)
    endDrag()
    endResize()
  })

  onMounted(() => {
    window.addEventListener('resize', scheduleViewportFit, { passive: true })
    window.visualViewport?.addEventListener('resize', scheduleViewportFit, { passive: true })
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

function getViewportSize() {
  return {
    width: Math.round(window.visualViewport?.width ?? window.innerWidth),
    height: Math.round(window.visualViewport?.height ?? window.innerHeight),
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}
