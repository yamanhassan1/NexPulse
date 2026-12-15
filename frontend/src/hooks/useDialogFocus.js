import { useEffect, useRef } from "react"

export const DIALOG_FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function useDialogFocus({
  open,
  dialogRef,
  initialFocusRef,
  onClose,
  closeDisabled = false,
}) {
  const previousFocusRef = useRef(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) return undefined
    const dialog = dialogRef.current
    if (!dialog) return undefined

    previousFocusRef.current = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"

    const focusInitial = () => {
      const initial = initialFocusRef?.current
      if (initial) {
        initial.focus()
        return
      }
      const first = dialog.querySelector(DIALOG_FOCUSABLE)
      first?.focus()
    }
    const frame = requestAnimationFrame(focusInitial)

    const handleKeyDown = (event) => {
      if (event.key === "Escape" && !closeDisabled) {
        event.preventDefault()
        onCloseRef.current?.()
        return
      }
      if (event.key !== "Tab") return

      const focusable = Array.from(dialog.querySelectorAll(DIALOG_FOCUSABLE))
        .filter((element) => !element.hidden && element.getAttribute("aria-hidden") !== "true")
      if (!focusable.length) {
        event.preventDefault()
        dialog.focus?.()
        return
      }

      const first = focusable[0]
      const last = focusable.at(-1)
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener("keydown", handleKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("keydown", handleKeyDown)
      document.body.style.overflow = previousOverflow
      previousFocusRef.current?.focus?.()
    }
  }, [open, closeDisabled, dialogRef, initialFocusRef])
}
