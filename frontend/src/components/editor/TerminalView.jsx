import { memo, useEffect, useRef } from "react"
import { io } from "socket.io-client"
import { Terminal } from "@xterm/xterm"
import { FitAddon } from "@xterm/addon-fit"
import { SearchAddon } from "@xterm/addon-search"
import { SerializeAddon } from "@xterm/addon-serialize"
import { Unicode11Addon } from "@xterm/addon-unicode11"
import { WebLinksAddon } from "@xterm/addon-web-links"
import "@xterm/xterm/css/xterm.css"
import { api } from "../../utils/axios"

const TERMINAL_URL =
  import.meta.env.VITE_TERMINAL_URL ||
  import.meta.env.VITE_SERVER_URL ||
  (typeof window === "undefined" ? "" : window.location.origin)

const DARK_ANSI = {
  black: "#18181b",
  red: "#f87171",
  green: "#4ade80",
  yellow: "#facc15",
  blue: "#60a5fa",
  magenta: "#c084fc",
  cyan: "#22d3ee",
  white: "#e4e4e7",
  brightBlack: "#71717a",
  brightRed: "#fca5a5",
  brightGreen: "#86efac",
  brightYellow: "#fde047",
  brightBlue: "#93c5fd",
  brightMagenta: "#d8b4fe",
  brightCyan: "#67e8f9",
  brightWhite: "#fafafa",
}

const LIGHT_ANSI = {
  black: "#18181b",
  red: "#b91c1c",
  green: "#15803d",
  yellow: "#a16207",
  blue: "#1d4ed8",
  magenta: "#7e22ce",
  cyan: "#0e7490",
  white: "#3f3f46",
  brightBlack: "#52525b",
  brightRed: "#dc2626",
  brightGreen: "#16a34a",
  brightYellow: "#ca8a04",
  brightBlue: "#2563eb",
  brightMagenta: "#9333ea",
  brightCyan: "#0891b2",
  brightWhite: "#18181b",
}

const buildXtermTheme = (theme) => {
  const isLight = theme?.type === "light"
  return {
    background: theme?.bg || (isLight ? "#ffffff" : "#18181b"),
    foreground: theme?.fg || (isLight ? "#18181b" : "#e4e4e7"),
    cursor: theme?.cursor || theme?.accent || (isLight ? "#2563eb" : "#60a5fa"),
    cursorAccent: theme?.bg || (isLight ? "#ffffff" : "#18181b"),
    selectionBackground: theme?.selection || (isLight ? "#dbeafe" : "#3f3f46"),
    selectionForeground: undefined,
    ...(isLight ? LIGHT_ANSI : DARK_ANSI),
  }
}

const searchDecorations = (theme) => {
  const isLight = theme?.type === "light"
  return {
    matchBackground: isLight ? "#fde68a" : "#4d3f12",
    matchBorder: isLight ? "#f59e0b" : "#a16207",
    matchOverviewRuler: isLight ? "#f59e0b" : "#a16207",
    activeMatchBackground: isLight ? "#fb923c" : "#b45309",
    activeMatchBorder: isLight ? "#c2410c" : "#f59e0b",
    activeMatchColorOverviewRuler: isLight ? "#c2410c" : "#f59e0b",
  }
}

const safeSocketMessage = (error) => {
  const message = String(error?.message || "").toLowerCase()
  if (message.includes("unauthorized") || message.includes("session")) {
    return "Your sign-in session may have expired. Sign in and retry."
  }
  if (message.includes("origin")) {
    return "This app origin is not allowed to connect to the terminal service."
  }
  return "Could not connect to the terminal service. Check the connection and retry."
}

const socketHttpStatus = (error) => {
  const candidates = [error?.description, error?.context?.status, error?.status]
  return candidates
    .map(Number)
    .find((status) => Number.isInteger(status) && status >= 400 && status < 600)
}

const safeSessionMessage = (error) => {
  const message = String(error?.message || "").toLowerCase()
  if (message.includes("project") || message.includes("permission") || message.includes("owner")) {
    return "The project is unavailable or you do not have access to it."
  }
  if (message.includes("capacity") || message.includes("session limit")) {
    return "Terminal capacity is full. Close another terminal or retry shortly."
  }
  if (message.includes("too large") || message.includes("413")) {
    return "The project files exceed the terminal sync limit."
  }
  return "The terminal session could not be started. Retry or check the service."
}

const safeSyncWarning = (payload) => {
  const message = String(payload?.message || "").toLowerCase()
  if (message.includes("concurrent") || message.includes("changed")) {
    return "Concurrent file edits were detected. Review the terminal and editor copies before continuing."
  }
  if (message.includes("limit") || message.includes("quota") || message.includes("large")) {
    return "Project file storage limits prevented terminal changes from syncing."
  }
  return "Project file sync is unavailable. Recent terminal changes may not be saved."
}

const copyToClipboard = async (text) => {
  if (!text) return false
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return true
  }
  const helper = document.createElement("textarea")
  helper.value = text
  helper.setAttribute("readonly", "")
  helper.style.position = "fixed"
  helper.style.opacity = "0"
  document.body.appendChild(helper)
  helper.select()
  const copied = document.execCommand("copy")
  document.body.removeChild(helper)
  return copied
}

const readClipboard = async () => {
  if (navigator.clipboard?.readText) return navigator.clipboard.readText()
  return ""
}

function TerminalView({
  session,
  projectId,
  theme,
  active,
  splitPane,
  onStateChange,
  onActions,
  onSelectionChange,
  onSearchRequested,
  onActionError,
  onAuthenticationRequired,
  onFilesChanged,
  onCwdChange,
  onCommandStateChange,
  onActivate,
}) {
  const containerRef = useRef(null)
  const terminalRef = useRef(null)
  const fitAddonRef = useRef(null)
  const searchAddonRef = useRef(null)
  const socketRef = useRef(null)
  const onFilesChangedRef = useRef(onFilesChanged)
  const onCwdChangeRef = useRef(onCwdChange)
  const onCommandStateChangeRef = useRef(onCommandStateChange)
  const activeRef = useRef(active)
  const visibleRef = useRef(active || Boolean(splitPane))
  const readyRef = useRef(false)
  const initializedSocketIdRef = useRef("")
  const themeRef = useRef(theme)
  const shellRef = useRef(session.shell || "bash")

  useEffect(() => {
    onFilesChangedRef.current = onFilesChanged
    onCwdChangeRef.current = onCwdChange
    onCommandStateChangeRef.current = onCommandStateChange
  }, [onCwdChange, onCommandStateChange, onFilesChanged])

  useEffect(() => {
    activeRef.current = active
    visibleRef.current = active || Boolean(splitPane)
    if (!visibleRef.current) return

    const terminal = terminalRef.current
    const fitAddon = fitAddonRef.current
    const socket = socketRef.current
    const container = containerRef.current
    if (!terminal || !fitAddon || !socket || !container?.clientWidth || !container?.clientHeight) {
      return
    }

    fitAddon.fit()
    if (socket.connected && readyRef.current) {
      socket.emit("terminal:resize", terminal.cols, terminal.rows)
    }
    if (active && !container.contains(document.activeElement)) terminal.focus()
  }, [active, splitPane])

  useEffect(() => {
    themeRef.current = theme
    if (terminalRef.current) {
      terminalRef.current.options.theme = buildXtermTheme(theme)
    }
  }, [theme])

  useEffect(() => {
    const container = containerRef.current
    if (!container || !projectId) return undefined

    let disposed = false
    let fitFrame = 0
    const bufferKey = `nexpulse:terminal:${projectId}:${session.id}`
    const terminal = new Terminal({
      cursorBlink: true,
      cursorStyle: "block",
      convertEol: false,
      disableStdin: true,
      fontSize: 13,
      fontFamily: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
      lineHeight: 1.2,
      letterSpacing: 0,
      scrollback: 10000,
      theme: buildXtermTheme(themeRef.current),
      macOptionIsMeta: true,
      rightClickSelectsWord: true,
      allowTransparency: false,
      allowProposedApi: true,
    })
    const fitAddon = new FitAddon()
    const searchAddon = new SearchAddon()
    const serializeAddon = new SerializeAddon()
    const unicode11Addon = new Unicode11Addon()
    terminal.loadAddon(fitAddon)
    terminal.loadAddon(searchAddon)
    terminal.loadAddon(serializeAddon)
    terminal.loadAddon(unicode11Addon)
    terminal.unicode.activeVersion = "11"
    terminal.loadAddon(
      new WebLinksAddon((_event, uri) => {
        if (/^https?:\/\//i.test(uri)) {
          window.open(uri, "_blank", "noopener,noreferrer")
        }
      }),
    )
    terminal.open(container)
    terminalRef.current = terminal
    fitAddonRef.current = fitAddon
    searchAddonRef.current = searchAddon

    // Restore the previous buffer for this tab after a reload while the backend
    // session is still inside its reconnect grace window.
    try {
      const restored = window.sessionStorage.getItem(bufferKey)
      if (restored) terminal.write(restored)
    } catch {
      // sessionStorage can be unavailable in private or locked-down contexts.
    }

    const persistBuffer = () => {
      try {
        const serialized = serializeAddon.serialize({ scrollback: 1000 })
        if (serialized.length > 400_000) {
          window.sessionStorage.removeItem(bufferKey)
        } else {
          window.sessionStorage.setItem(bufferKey, serialized)
        }
      } catch {
        // Ignore serialization/quota failures.
      }
    }

    const osc7Disposable = terminal.parser.registerOscHandler(7, (data) => {
      try {
        const url = new URL(data)
        const cwd = decodeURIComponent(url.pathname || "")
        if (cwd) onCwdChangeRef.current?.(session.id, cwd)
      } catch {
        // Ignore malformed OSC 7 payloads from user programs.
      }
      return true
    })
    const osc133Disposable = terminal.parser.registerOscHandler(133, (data) => {
      const marker = String(data || "").charAt(0)
      if (marker === "C") onCommandStateChangeRef.current?.(session.id, "running")
      else if (marker === "D") onCommandStateChangeRef.current?.(session.id, "idle")
      return true
    })

    const socket = io(TERMINAL_URL, {
      path: "/socket.io",
      withCredentials: true,
      transports: ["polling", "websocket"],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      timeout: 10000,
    })
    socketRef.current = socket
    let permanentFailureHandled = false
    let authFailureHandled = false

    const logConnectionDiagnostic = (event, error = null, attempt = null, reason = null) => {
      if (!import.meta.env.DEV) return
      console.info("[terminal-socket]", event, {
        status: socketHttpStatus(error) ?? null,
        transport: socket.io.engine?.transport?.name ?? "unknown",
        attempt,
        reason,
      })
    }

    const stopForPermanentFailure = (status) => {
      if (permanentFailureHandled) return
      permanentFailureHandled = true
      socket.io.reconnection(false)
      reportState(
        "error",
        status === 403
          ? "This app origin is not allowed to connect to the terminal service."
          : "The terminal service rejected the connection. Retry after checking your sign-in.",
      )
      socket.disconnect()
    }

    const verifySessionAfterAuthError = async () => {
      if (authFailureHandled) return
      authFailureHandled = true
      stopForPermanentFailure(401)
      try {
        await api.get("/api/me")
        reportState(
          "error",
          "The terminal service rejected authentication. Retry or contact support.",
        )
      } catch (error) {
        if (error.response?.status === 401) {
          reportState("error", "Your sign-in session expired. Sign in again to continue.")
          onAuthenticationRequired()
          return
        }
        reportState(
          "error",
          "Could not verify your sign-in session. Retry when NexPulse is reachable.",
        )
      }
    }

    const reportState = (status, error = "") => {
      if (disposed) return
      readyRef.current = status === "ready"
      terminal.options.disableStdin = !readyRef.current
      onStateChange(session.id, status, error)
    }

    const fitAndResize = () => {
      if (
        disposed ||
        !container.isConnected ||
        !container.clientWidth ||
        !container.clientHeight
      ) {
        return
      }

      fitAddon.fit()
      if (visibleRef.current && socket.connected && readyRef.current) {
        socket.emit("terminal:resize", terminal.cols, terminal.rows)
      }
    }

    const scheduleFit = () => {
      cancelAnimationFrame(fitFrame)
      fitFrame = requestAnimationFrame(fitAndResize)
    }

    const initSession = () => {
      if (initializedSocketIdRef.current === socket.id) return
      initializedSocketIdRef.current = socket.id
      reportState("starting")
      scheduleFit()
      socket.emit("terminal:init", {
        projectId,
        cols: terminal.cols || 80,
        rows: terminal.rows || 24,
        shell: shellRef.current,
      })
    }

    const copySelection = async () => {
      const selection = terminal.getSelection()
      if (!selection) return false
      return copyToClipboard(selection)
    }

    const pasteClipboard = async () => {
      const text = await readClipboard()
      if (text) terminal.paste(text)
    }

    const clearTerminal = () => {
      terminal.clear()
      terminal.focus()
    }

    const search = (query, direction = "next") => {
      if (!query) return false
      const options = { decorations: searchDecorations(themeRef.current) }
      return direction === "previous"
        ? searchAddon.findPrevious(query, options)
        : searchAddon.findNext(query, options)
    }

    // The server caps a single input frame at 64 KiB. Split larger pastes and
    // binary sequences into ordered chunks, keeping surrogate pairs intact.
    const sendInput = (data) => {
      if (!data || !socket.connected || !readyRef.current) return
      const chunkSize = 16 * 1024
      let offset = 0
      while (offset < data.length) {
        let end = Math.min(offset + chunkSize, data.length)
        if (end < data.length) {
          const last = data.charCodeAt(end - 1)
          if (last >= 0xd800 && last <= 0xdbff) end -= 1
        }
        socket.emit("terminal:write", data.slice(offset, end))
        offset = end
      }
    }

    const interrupt = () => {
      if (socket.connected && readyRef.current) {
        sendInput("\x03")
        terminal.focus()
      }
    }

    onActions(session.id, {
      clear: clearTerminal,
      copy: copySelection,
      paste: pasteClipboard,
      search,
      interrupt,
      focus: () => terminal.focus(),
      scrollToBottom: () => terminal.scrollToBottom(),
    })

    const selectionDisposable = terminal.onSelectionChange(() => {
      if (!disposed) onSelectionChange(session.id, Boolean(terminal.getSelection()))
    })
    const dataDisposable = terminal.onData((data) => {
      sendInput(data)
    })
    const binaryDisposable = terminal.onBinary((data) => {
      sendInput(data)
    })

    terminal.attachCustomKeyEventHandler((event) => {
      if (!visibleRef.current || event.type !== "keydown") return true

      const modifier = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()
      if (modifier && event.shiftKey && key === "c") {
        event.preventDefault()
        void copySelection().catch((error) => onActionError(error))
        return false
      }
      if (modifier && event.shiftKey && key === "v") {
        event.preventDefault()
        void pasteClipboard().catch((error) => onActionError(error))
        return false
      }
      if (event.ctrlKey && !event.shiftKey && event.key === "Insert") {
        event.preventDefault()
        void copySelection().catch((error) => onActionError(error))
        return false
      }
      if (event.shiftKey && !event.ctrlKey && event.key === "Insert") {
        event.preventDefault()
        void pasteClipboard().catch((error) => onActionError(error))
        return false
      }
      if (modifier && !event.shiftKey && key === "c" && terminal.hasSelection()) {
        event.preventDefault()
        void copySelection().catch((error) => onActionError(error))
        return false
      }
      if (modifier && !event.shiftKey && key === "v") {
        event.preventDefault()
        void pasteClipboard().catch((error) => onActionError(error))
        return false
      }
      if (modifier && !event.shiftKey && key === "f") {
        event.preventDefault()
        onSearchRequested()
        return false
      }
      if (modifier && !event.shiftKey && key === "l") {
        event.preventDefault()
        clearTerminal()
        return false
      }
      return true
    })

    socket.on("connect", () => {
      logConnectionDiagnostic("connect")
      reportState("starting")
      socket.emit("terminal:resume", (result) => {
        if (!socket.connected) return
        if (result?.resumed) {
          initializedSocketIdRef.current = socket.id
          scheduleFit()
          reportState("ready")
          return
        }
        initializedSocketIdRef.current = null
        initSession()
      })
    })
    socket.on("terminal:ready", (payload) => {
      if (payload?.cwd) onCwdChangeRef.current?.(session.id, payload.cwd)
      reportState("ready")
      onCommandStateChangeRef.current?.(session.id, "idle")
      scheduleFit()
      terminal.focus()
    })
    socket.on("terminal:data", (chunk) => {
      terminal.write(typeof chunk === "string" ? chunk : String(chunk ?? ""))
    })
    socket.on("terminal:error", (payload) => {
      reportState("error", safeSessionMessage(payload))
    })
    socket.on("terminal:files-changed", (changes) => {
      if (Array.isArray(changes)) onFilesChangedRef.current?.(changes)
    })
    socket.on("terminal:sync-warning", (payload) => {
      reportState("ready", safeSyncWarning(payload))
    })
    socket.on("terminal:idle-warning", (payload) => {
      const idleMinutes = Math.round(Number(payload?.idleTimeoutMs) / 60000)
      const warning = idleMinutes > 0
        ? `Terminal will close after ${idleMinutes} minutes without activity.`
        : "Terminal is approaching its idle timeout."
      reportState("ready", warning)
    })
    socket.on("terminal:access-revoked", (payload) => {
      reportState("error", safeSessionMessage(payload))
      onCommandStateChangeRef.current?.(session.id, "idle")
      socket.disconnect()
    })
    socket.on("terminal:exit", (payload) => {
      const idleMinutes = Math.round(Number(payload?.idleTimeoutMs) / 60000)
      const idleDuration = Number.isFinite(idleMinutes) && idleMinutes > 0
        ? `${idleMinutes} minute${idleMinutes === 1 ? "" : "s"}`
        : "an extended period"
      const message = payload?.reason === "idle"
        ? `Terminal closed after ${idleDuration} without activity.`
        : payload?.reason === "max-duration"
          ? "Terminal closed because it reached the maximum session duration."
        : `Shell exited with code ${Number(payload?.exitCode) || 0}.`
      reportState("terminated", message)
      onCommandStateChangeRef.current?.(session.id, "idle")
    })
    socket.on("connect_error", (error) => {
      const status = socketHttpStatus(error)
      logConnectionDiagnostic("connect_error", error)
      if (status === 401 || /unauthorized|session not found|invalid session/i.test(error.message)) {
        void verifySessionAfterAuthError()
        return
      }
      if (status === 403) {
        stopForPermanentFailure(status)
        return
      }
      reportState("error", safeSocketMessage(error))
    })
    socket.on("disconnect", (reason) => {
      logConnectionDiagnostic("disconnect", null, null, reason)
      readyRef.current = false
      onCommandStateChangeRef.current?.(session.id, "idle")
      if (reason === "io server disconnect") {
        reportState("disconnected", "The server closed this terminal session. Retry to start a new one.")
      } else if (reason !== "io client disconnect") {
        reportState("reconnecting")
      }
    })
    socket.io.on("reconnect_attempt", (attempt) => {
      logConnectionDiagnostic("reconnect_attempt", null, attempt)
      reportState("reconnecting")
    })
    socket.io.on("reconnect_error", (error) => {
      const status = socketHttpStatus(error)
      logConnectionDiagnostic("reconnect_error", error)
      if (status === 401 || /unauthorized|session not found|invalid session/i.test(error.message)) {
        void verifySessionAfterAuthError()
      } else if (status === 403) {
        stopForPermanentFailure(status)
      }
    })
    socket.io.on("reconnect_failed", () => {
      logConnectionDiagnostic("reconnect_failed")
      reportState("disconnected", "The terminal could not reconnect. Retry to start a new session.")
    })

    const observer = new ResizeObserver(scheduleFit)
    observer.observe(container)
    scheduleFit()
    // Only keep the serialized scrollback for a real page reload/navigation.
    // Closing the panel or switching projects should not resurrect stale output
    // in a later terminal that happens to reuse the same client-side tab id.
    let pageHiding = false
    const markPageHiding = () => {
      pageHiding = true
      persistBuffer()
    }
    window.addEventListener("pagehide", markPageHiding)
    window.addEventListener("beforeunload", markPageHiding)

    return () => {
      disposed = true
      cancelAnimationFrame(fitFrame)
      if (pageHiding) {
        persistBuffer()
      } else {
        try {
          window.sessionStorage.removeItem(bufferKey)
        } catch {
          // Ignore sessionStorage failures.
        }
      }
      window.removeEventListener("pagehide", markPageHiding)
      window.removeEventListener("beforeunload", markPageHiding)
      observer.disconnect()
      dataDisposable.dispose()
      binaryDisposable.dispose()
      selectionDisposable.dispose()
      osc7Disposable.dispose()
      osc133Disposable.dispose()
      socket.removeAllListeners()
      socket.io.removeAllListeners()
      if (socket.connected && initializedSocketIdRef.current === socket.id) {
        const closeFallback = window.setTimeout(() => socket.disconnect(), 250)
        socket.emit("terminal:close", () => {
          window.clearTimeout(closeFallback)
          socket.disconnect()
        })
      } else {
        socket.disconnect()
      }
      terminal.dispose()
      onActions(session.id, null)
      onSelectionChange(session.id, false)
      onCommandStateChangeRef.current?.(session.id, "idle")
      socketRef.current = null
      terminalRef.current = null
      fitAddonRef.current = null
      searchAddonRef.current = null
      readyRef.current = false
    }
  }, [
    onActionError,
    onActions,
    onSearchRequested,
    onSelectionChange,
    onStateChange,
    onAuthenticationRequired,
    projectId,
    session.id,
    session.retry,
  ])

  const paneClass = splitPane === "right"
    ? "absolute inset-y-0 right-0 w-1/2 border-l border-line dark:border-line-dark"
    : splitPane === "left"
      ? "absolute inset-y-0 left-0 w-1/2"
      : "absolute inset-0"

  return (
    <div
      role="tabpanel"
      aria-label={session.name}
      hidden={!active && !splitPane}
      className={`${paneClass} min-h-0 min-w-0 overflow-hidden px-3 py-2`}
      onMouseDown={() => {
        onActivate?.(session.id)
        terminalRef.current?.focus()
      }}
    >
      <div ref={containerRef} className="h-full w-full" />
    </div>
  )
}

export default memo(TerminalView)
