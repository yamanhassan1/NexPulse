import { useCallback, useEffect, useRef, useState } from "react"

/**
 * Accessible popover menu used by the composer controls.
 *
 * The trigger is a real button with aria-haspopup/aria-expanded; the panel is a
 * role="menu" with arrow-key navigation, Home/End, Escape to close (focus
 * returns to the trigger), outside-click dismissal and Tab to leave.
 *
 * `placement` decides whether the panel opens above or below the trigger;
 * controls that live at the bottom of the sidebar use "top" so the menu is
 * never clipped off-screen.
 */
function AiMenu({
  label,
  trigger,
  triggerClassName = "",
  triggerTitle,
  placement = "top",
  align = "left",
  disabled = false,
  menuLabel,
  menuClassName = "",
  children,
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)

  const close = useCallback((returnFocus = false) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  const toggle = () => {
    if (disabled) return
    setOpen((value) => !value)
  }

  // Dismiss on outside pointer press or Escape.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault()
        close(true)
      }
    }
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open, close])

  // Move focus into the menu when it opens.
  useEffect(() => {
    if (!open) return
    const selected = menuRef.current?.querySelector('[aria-checked="true"]')
    const first = menuRef.current?.querySelector('[role^="menuitem"]:not([disabled])')
    ;(selected ?? first)?.focus()
  }, [open])

  const onMenuKeyDown = (event) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll('[role^="menuitem"]:not([disabled])') ?? [],
    )
    if (!items.length) return
    const index = items.indexOf(document.activeElement)
    if (event.key === "ArrowDown") {
      event.preventDefault()
      items[(index + 1) % items.length]?.focus()
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      items[(index - 1 + items.length) % items.length]?.focus()
    } else if (event.key === "Home") {
      event.preventDefault()
      items[0]?.focus()
    } else if (event.key === "End") {
      event.preventDefault()
      items[items.length - 1]?.focus()
    } else if (event.key === "Tab") {
      setOpen(false)
    }
  }

  return (
    <div ref={rootRef} className="relative min-w-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={triggerTitle}
        onClick={toggle}
        disabled={disabled}
        className={triggerClassName}
      >
        {trigger}
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={menuLabel || label}
          onKeyDown={onMenuKeyDown}
          onClick={(event) => {
            // Selecting any item dismisses the menu.
            if (event.target.closest('[role^="menuitem"]')) setOpen(false)
          }}
          className={`absolute z-50 rounded-lg border border-line bg-panel p-1 shadow-lg shadow-black/10 dark:border-line-dark dark:bg-ink-850 dark:shadow-black/40 ${
            placement === "top" ? "bottom-full mb-1" : "top-full mt-1"
          } ${align === "right" ? "right-0" : "left-0"} ${menuClassName}`}
        >
          {children}
        </div>
      )}
    </div>
  )
}

export const menuItemClass =
  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] text-graphite transition-colors hover:bg-hover focus-visible:bg-hover focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40 dark:text-mist dark:hover:bg-ink-800 dark:focus-visible:bg-ink-800"

export const menuMetaClass = "text-[9.5px] leading-snug text-subtle dark:text-faint"

export default AiMenu