import { useCallback, useEffect, useRef } from "react"

/**
 * Draggable boundary on the sidebar's left edge. Also a keyboard-operable
 * separator: ArrowLeft/Right resize, Shift+Arrow jumps a preset step,
 * Home/End go to the limits and Enter cycles the width presets.
 */
function AiResizeHandle({ width, min, max, dragging, onPointerDown, onKeyDown, onDoubleClick }) {
  const ref = useRef(null)

  // While dragging, show a resize cursor everywhere so the pointer can leave
  // the thin handle without losing the affordance.
  useEffect(() => {
    if (!dragging) return
    const previous = document.body.style.cursor
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
    return () => {
      document.body.style.cursor = previous
      document.body.style.userSelect = ""
    }
  }, [dragging])

  const handlePointerDown = useCallback(
    (event) => {
      ref.current?.setPointerCapture?.(event.pointerId)
      onPointerDown(event)
    },
    [onPointerDown],
  )

  return (
    <div
      ref={ref}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize AI sidebar"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onDoubleClick}
      title="Drag to resize · double-click to cycle presets"
      className={`absolute inset-y-0 left-0 z-10 hidden w-1.5 cursor-col-resize touch-none outline-none transition-colors hover:bg-brand-500/40 focus-visible:bg-brand-500/60 sm:block ${
        dragging ? "bg-brand-500/60" : ""
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute left-1/2 top-1/2 h-8 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-line transition-opacity dark:bg-line-dark ${
          dragging ? "opacity-100" : "opacity-0 hover:opacity-100"
        }`}
      />
    </div>
  )
}

export default AiResizeHandle