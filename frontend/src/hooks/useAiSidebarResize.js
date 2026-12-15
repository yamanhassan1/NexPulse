import { useCallback, useEffect, useRef, useState } from "react"

// Width presets for the AI sidebar, in pixels.
export const AI_SIDEBAR_WIDTHS = { compact: 320, normal: 380, expanded: 520 }
export const AI_SIDEBAR_MIN = 320
export const AI_SIDEBAR_MAX = 650
export const AI_SIDEBAR_COLLAPSED = 48

const WIDTH_KEY = "nexpulse:ai-sidebar-width"
const COLLAPSED_KEY = "nexpulse:ai-sidebar-collapsed"

const clamp = (value) => Math.min(AI_SIDEBAR_MAX, Math.max(AI_SIDEBAR_MIN, Math.round(value)))

const readStoredWidth = () => {
  if (typeof window === "undefined") return AI_SIDEBAR_WIDTHS.normal
  try {
    const stored = Number(window.localStorage.getItem(WIDTH_KEY))
    return Number.isFinite(stored) && stored > 0 ? clamp(stored) : AI_SIDEBAR_WIDTHS.normal
  } catch {
    return AI_SIDEBAR_WIDTHS.normal
  }
}

const readStoredCollapsed = () => {
  if (typeof window === "undefined") return false
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === "true"
  } catch {
    return false
  }
}

/**
 * Owns the AI sidebar's width and collapsed state.
 *
 * Width is restored from localStorage in the state initialiser (so there is no
 * flash of the default width) and persisted on change. Resizing never remounts
 * the sidebar: only the container width changes, so the conversation, mode,
 * model, composer text and any in-flight stream are preserved.
 */
export default function useAiSidebarResize() {
  const [width, setWidth] = useState(readStoredWidth)
  const [collapsed, setCollapsed] = useState(readStoredCollapsed)
  const [dragging, setDragging] = useState(false)
  const dragRef = useRef(null)

  useEffect(() => {
    try {
      window.localStorage.setItem(WIDTH_KEY, String(width))
    } catch {
      /* storage can be unavailable; width is a convenience, not state we own */
    }
  }, [width])

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSED_KEY, String(collapsed))
    } catch {
      /* ignore */
    }
  }, [collapsed])

  const startDrag = useCallback(
    (event) => {
      if (collapsed) return
      event.preventDefault()
      dragRef.current = { startX: event.clientX, startWidth: width }
      setDragging(true)
    },
    [collapsed, width],
  )

  useEffect(() => {
    if (!dragging) return
    const onMove = (event) => {
      const origin = dragRef.current
      if (!origin) return
      // The handle sits on the sidebar's left edge, so dragging left widens it.
      setWidth(clamp(origin.startWidth + (origin.startX - event.clientX)))
    }
    const onUp = () => {
      dragRef.current = null
      setDragging(false)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
    }
  }, [dragging])

  const onHandleKeyDown = useCallback((event) => {
    const step = event.shiftKey ? 64 : 16
    if (event.key === "ArrowLeft") {
      event.preventDefault()
      setWidth((current) => clamp(current + step))
    } else if (event.key === "ArrowRight") {
      event.preventDefault()
      setWidth((current) => clamp(current - step))
    } else if (event.key === "Home") {
      event.preventDefault()
      setWidth(AI_SIDEBAR_MIN)
    } else if (event.key === "End") {
      event.preventDefault()
      setWidth(AI_SIDEBAR_MAX)
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      setWidth((current) =>
        current < 350
          ? AI_SIDEBAR_WIDTHS.normal
          : current < 450
            ? AI_SIDEBAR_WIDTHS.expanded
            : AI_SIDEBAR_WIDTHS.compact,
      )
    }
  }, [])

  // Double-click / "cycle" button walks compact -> normal -> expanded -> compact.
  const cycleWidth = useCallback(() => {
    setWidth((current) =>
      current < 350
        ? AI_SIDEBAR_WIDTHS.normal
        : current < 450
          ? AI_SIDEBAR_WIDTHS.expanded
          : AI_SIDEBAR_WIDTHS.compact,
    )
  }, [])

  const collapse = useCallback(() => setCollapsed(true), [])
  const expand = useCallback(() => setCollapsed(false), [])
  const toggleCollapsed = useCallback(() => setCollapsed((value) => !value), [])

  return {
    width,
    setWidth,
    collapsed,
    collapse,
    expand,
    toggleCollapsed,
    dragging,
    startDrag,
    onHandleKeyDown,
    cycleWidth,
  }
}