import { memo, useCallback, useEffect, useRef, useState } from "react"
import {
  Ban,
  ChevronDown,
  ChevronUp,
  Clipboard,
  Copy,
  Columns2,
  FolderOpen,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Plus,
  RotateCw,
  Search,
  SquareTerminal,
  Trash2,
  X,
} from "lucide-react"
import { useTheme } from "../../hooks/themeContext"
import TerminalView from "./TerminalView"

const STATUS_BADGE = {
  connecting: { label: "Connecting", dot: "bg-amber-400 animate-pulse" },
  starting: { label: "Starting shell", dot: "bg-amber-400 animate-pulse" },
  ready: { label: "Connected", dot: "bg-emerald-500" },
  reconnecting: { label: "Reconnecting", dot: "bg-amber-400 animate-pulse" },
  disconnected: { label: "Disconnected", dot: "bg-zinc-400" },
  error: { label: "Unavailable", dot: "bg-red-500" },
  terminated: { label: "Exited", dot: "bg-zinc-400" },
}

const SHELLS = [
  { id: "bash", label: "bash" },
  { id: "zsh", label: "zsh" },
  { id: "sh", label: "sh" },
]

const formatCwd = (cwd, projectName) => {
  if (!cwd) return "/workspace"
  if (cwd === "/workspace") return projectName || "/workspace"
  if (cwd.startsWith("/workspace/")) {
    return projectName
      ? `${projectName}/${cwd.slice("/workspace/".length)}`
      : cwd.slice("/workspace/".length)
  }
  return cwd
}

function ProjectTerminal({
  projectId,
  projectName = "",
  height = 260,
  onHeightChange,
  maximized = false,
  onToggleMaximized,
  onClose,
  onAuthenticationRequired,
  onFilesChanged,
}) {
  const { theme } = useTheme()
  const [sessions, setSessions] = useState(() => [
    { id: "terminal-1", name: "Terminal 1", retry: 0, shell: "bash" },
  ])
  const [activeSessionId, setActiveSessionId] = useState("terminal-1")
  const [sessionStates, setSessionStates] = useState({})
  const [selectedSessions, setSelectedSessions] = useState({})
  const [cwdBySession, setCwdBySession] = useState({})
  const [commandStates, setCommandStates] = useState({})
  const [splitPair, setSplitPair] = useState(null)
  const [selectedShell, setSelectedShell] = useState("bash")
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")
  const [menuOpen, setMenuOpen] = useState(false)
  const [actionError, setActionError] = useState("")
  const nextSessionNumberRef = useRef(1)
  const actionsRef = useRef(new Map())
  const searchInputRef = useRef(null)
  const resizeRef = useRef(null)

  const activeSession = sessions.find((session) => session.id === activeSessionId) ?? sessions[0]
  const activeState = activeSession
    ? sessionStates[activeSession.id] ?? { status: "connecting", error: "" }
    : { status: "disconnected", error: "" }
  const badge = STATUS_BADGE[activeState.status] ?? STATUS_BADGE.connecting
  const hasSelection = Boolean(selectedSessions[activeSession?.id])
  const isRunning = commandStates[activeSession?.id] === "running"
  const activeCwd = cwdBySession[activeSession?.id] || "/workspace"
  const splitActive = Boolean(
    splitPair &&
    sessions.some((session) => session.id === splitPair.left) &&
    sessions.some((session) => session.id === splitPair.right),
  )

  const onStateChange = useCallback((id, status, error = "") => {
    setSessionStates((current) => ({ ...current, [id]: { status, error } }))
  }, [])

  const onSelectionChange = useCallback((id, selected) => {
    setSelectedSessions((current) => ({ ...current, [id]: selected }))
  }, [])

  const onActions = useCallback((id, actions) => {
    if (actions) actionsRef.current.set(id, actions)
    else actionsRef.current.delete(id)
  }, [])

  const onCwdChange = useCallback((id, cwd) => {
    setCwdBySession((current) =>
      current[id] === cwd ? current : { ...current, [id]: cwd },
    )
  }, [])

  const onCommandStateChange = useCallback((id, state) => {
    setCommandStates((current) =>
      current[id] === state ? current : { ...current, [id]: state },
    )
  }, [])

  const handleActionError = useCallback((error) => {
    console.error(`[terminal clipboard] ${error?.message || error}`)
    setActionError("Clipboard access was denied or is unavailable in this browser.")
  }, [])

  const handleSearchRequested = useCallback(() => setSearchOpen(true), [])

  const createSession = useCallback((shell = "bash") => {
    const number = ++nextSessionNumberRef.current
    return {
      id: `terminal-${number}`,
      name: `Terminal ${number}`,
      retry: 0,
      shell,
    }
  }, [])

  const handleAddSession = useCallback((shell = selectedShell) => {
    const session = createSession(shell)
    setSessions((current) => [...current, session])
    setActiveSessionId(session.id)
    setSplitPair(null)
    setSearchOpen(false)
    setSearchQuery("")
    setActionError("")
  }, [createSession, selectedShell])

  const selectSession = useCallback((id) => {
    setActiveSessionId(id)
    setActionError("")
    setSplitPair((current) => {
      if (!current) return current
      return current.left === id || current.right === id ? current : null
    })
  }, [])

  const handleCloseSession = useCallback(
    (id) => {
      const index = sessions.findIndex((session) => session.id === id)
      if (index < 0) return
      const remaining = sessions.filter((session) => session.id !== id)

      setSessionStates((current) => {
        const next = { ...current }
        delete next[id]
        return next
      })
      setSelectedSessions((current) => {
        const next = { ...current }
        delete next[id]
        return next
      })
      setCwdBySession((current) => {
        const next = { ...current }
        delete next[id]
        return next
      })
      setCommandStates((current) => {
        const next = { ...current }
        delete next[id]
        return next
      })
      setSplitPair((current) =>
        current && (current.left === id || current.right === id) ? null : current,
      )

      if (!remaining.length) {
        setSessions([])
        onClose()
        return
      }

      setSessions(remaining)
      if (activeSessionId === id) {
        setActiveSessionId(remaining[Math.min(index, remaining.length - 1)].id)
      }
    },
    [activeSessionId, onClose, sessions],
  )

  const handleSplit = useCallback(() => {
    if (!activeSession) return
    if (splitActive) {
      setSplitPair(null)
      setActionError("")
      return
    }
    const other = sessions.find((session) => session.id !== activeSession.id)
    if (other) {
      setSplitPair({ left: activeSession.id, right: other.id })
    } else {
      const session = createSession(selectedShell)
      setSessions((current) => [...current, session])
      setSplitPair({ left: activeSession.id, right: session.id })
    }
    setActionError("")
  }, [activeSession, createSession, selectedShell, sessions, splitActive])

  const handleRetry = useCallback((id) => {
    setSessionStates((current) => ({ ...current, [id]: { status: "connecting", error: "" } }))
    setCommandStates((current) => ({ ...current, [id]: "idle" }))
    setSessions((current) =>
      current.map((session) =>
        session.id === id ? { ...session, retry: session.retry + 1 } : session,
      ),
    )
  }, [])

  const runAction = useCallback(async (action) => {
    const handler = actionsRef.current.get(activeSessionId)?.[action]
    if (!handler) return
    try {
      await handler()
      setActionError("")
    } catch (error) {
      handleActionError(error)
    }
  }, [activeSessionId, handleActionError])

  const handleSearch = useCallback(
    (direction = "next") => {
      if (!searchQuery) return
      const search = actionsRef.current.get(activeSessionId)?.search
      if (search && !search(searchQuery, direction)) {
        setActionError("No matching text found in this terminal.")
      } else {
        setActionError("")
      }
    },
    [activeSessionId, searchQuery],
  )

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
  }, [searchOpen])

  const handleResizeDown = (event) => {
    if (maximized || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    resizeRef.current = { y: event.clientY, height }
  }

  const handleResizeMove = (event) => {
    if (!resizeRef.current || !onHeightChange) return
    const maxHeight = Math.min(window.innerHeight * 0.72, 760)
    const next = resizeRef.current.height + resizeRef.current.y - event.clientY
    onHeightChange(Math.round(Math.min(maxHeight, Math.max(150, next))))
  }

  const handleResizeUp = (event) => {
    resizeRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const resizeWithKeyboard = (event) => {
    if (!onHeightChange || maximized) return
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
    event.preventDefault()
    const delta = event.key === "ArrowUp" ? 20 : -20
    const maxHeight = Math.min(window.innerHeight * 0.72, 760)
    onHeightChange(Math.round(Math.min(maxHeight, Math.max(150, height + delta))))
  }

  return (
    <section
      aria-label="Integrated terminal"
      style={maximized ? undefined : { height, maxHeight: "72vh" }}
      className={`relative flex min-h-0 flex-col border-t border-line bg-panel dark:border-line-dark dark:bg-ink-950 ${
        maximized ? "flex-1" : "shrink-0"
      }`}
    >
      {!maximized && (
        <div
          role="separator"
          aria-label="Resize terminal panel"
          aria-orientation="horizontal"
          aria-valuenow={height}
          aria-valuemin={150}
          aria-valuemax={760}
          tabIndex={0}
          onPointerDown={handleResizeDown}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeUp}
          onPointerCancel={handleResizeUp}
          onKeyDown={resizeWithKeyboard}
          className="absolute -top-1 left-0 z-20 h-2 w-full cursor-row-resize touch-none"
        >
          <span className="mx-auto mt-0.5 block h-1 w-12 rounded-full bg-line transition-colors hover:bg-brand-400 dark:bg-line-dark" />
        </div>
      )}

      <header className="flex min-h-10 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 dark:border-line-dark dark:bg-ink-900">
        <div className="flex shrink-0 items-center gap-1.5 px-1 text-[10px] font-semibold tracking-[0.12em] text-subtle dark:text-faint">
          <SquareTerminal size={14} />
          <span className="hidden sm:inline">TERMINAL</span>
        </div>

        <div role="tablist" aria-label="Terminal sessions" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {sessions.map((session) => {
            const state = sessionStates[session.id]?.status ?? "connecting"
            const tabIsActive = session.id === activeSessionId
            const statusClass = STATUS_BADGE[state]?.dot ?? STATUS_BADGE.connecting.dot
            const tabCwd = cwdBySession[session.id]
            return (
              <div
                key={session.id}
                className={`group flex h-8 shrink-0 items-center border-b-2 ${
                  tabIsActive
                    ? "border-brand-500 bg-panel text-graphite dark:bg-ink-950 dark:text-mist"
                    : "border-transparent text-subtle hover:bg-hover/70 dark:text-faint dark:hover:bg-ink-800/70"
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tabIsActive}
                  aria-label={`${session.name}, ${STATUS_BADGE[state]?.label ?? "Connecting"}`}
                  title={tabCwd ? `${session.name} · ${tabCwd}` : session.name}
                  onClick={() => selectSession(session.id)}
                  className="flex h-full items-center gap-2 px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400/60"
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${statusClass}`} />
                  <span>{session.name}</span>
                  {commandStates[session.id] === "running" && (
                    <span
                      aria-label="Command running"
                      title="Command running"
                      className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse"
                    />
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Close ${session.name}`}
                  title={`Close ${session.name}`}
                  onClick={() => handleCloseSession(session.id)}
                  className="mr-1 rounded p-1 text-subtle opacity-70 hover:bg-hover hover:text-graphite group-hover:opacity-100 dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
                >
                  <X size={12} />
                </button>
              </div>
            )
          })}
        </div>

        <span
          title={activeCwd}
          className="hidden shrink-0 items-center gap-1 text-[10px] text-subtle dark:text-faint lg:inline-flex"
        >
          <FolderOpen size={12} />
          <span className="max-w-44 truncate">{formatCwd(activeCwd, projectName)}</span>
        </span>

        <span
          title={activeState.error || badge.label}
          className="hidden shrink-0 items-center gap-1.5 text-[10px] text-subtle dark:text-faint sm:inline-flex"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${badge.dot}`} />
          {badge.label}
        </span>

        {activeState.status === "ready" && (
          <span
            title={isRunning ? "A command is running in the active shell" : "The active shell is at its prompt"}
            className={`hidden shrink-0 items-center gap-1 text-[10px] md:inline-flex ${
              isRunning ? "text-amber-600 dark:text-amber-400" : "text-subtle dark:text-faint"
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${isRunning ? "animate-pulse bg-amber-400" : "bg-emerald-500/70"}`} />
            {isRunning ? "Running" : "Ready"}
          </span>
        )}

        <label
          title="Shell used for new terminals"
          className="hidden shrink-0 items-center gap-1 rounded border border-line px-1.5 py-0.5 text-[10px] text-subtle dark:border-line-dark dark:text-faint md:inline-flex"
        >
          <span className="sr-only">Default shell for new terminals</span>
          <SquareTerminal size={12} aria-hidden="true" />
          <select
            aria-label="Default shell for new terminals"
            value={selectedShell}
            onChange={(event) => setSelectedShell(event.target.value)}
            className="cursor-pointer appearance-none bg-transparent pr-3 text-[10px] text-graphite outline-none dark:text-mist"
          >
            {SHELLS.map((shell) => (
              <option key={shell.id} value={shell.id} className="bg-surface text-graphite dark:bg-ink-900 dark:text-mist">
                {shell.label}
              </option>
            ))}
          </select>
        </label>

        <div className="relative flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => handleAddSession()}
            aria-label="New Terminal"
            title={`New ${selectedShell} terminal`}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-subtle hover:bg-hover hover:text-graphite dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <Plus size={14} />
            <span className="hidden sm:inline">New</span>
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen((open) => !open)}
            aria-label="Search terminal"
            title="Search terminal (Ctrl+F)"
            className={`rounded p-1.5 transition-colors hover:bg-hover dark:hover:bg-ink-800 ${
              searchOpen ? "text-brand-500" : "text-subtle dark:text-faint"
            }`}
          >
            <Search size={14} />
          </button>
          <button
            type="button"
            onClick={handleSplit}
            aria-label={splitActive ? "Close split terminal" : "Split terminal"}
            aria-pressed={splitActive}
            title={splitActive ? "Unsplit terminal" : "Split terminal"}
            className={`rounded p-1.5 transition-colors hover:bg-hover dark:hover:bg-ink-800 ${
              splitActive ? "text-brand-500" : "text-subtle dark:text-faint"
            }`}
          >
            <Columns2 size={14} />
          </button>
          <button
            type="button"
            onClick={() => runAction("copy")}
            disabled={!hasSelection}
            aria-label="Copy terminal selection"
            title="Copy selection"
            className="rounded p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite disabled:cursor-not-allowed disabled:opacity-40 dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <Copy size={14} />
          </button>
          <button
            type="button"
            onClick={() => runAction("paste")}
            aria-label="Paste into terminal"
            title="Paste into terminal"
            className="rounded p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <Clipboard size={14} />
          </button>
          <button
            type="button"
            onClick={() => runAction("interrupt")}
            disabled={activeState.status !== "ready"}
            aria-label="Interrupt running command"
            title="Send Ctrl+C"
            className="rounded p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite disabled:cursor-not-allowed disabled:opacity-40 dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <Ban size={14} />
          </button>
          <button
            type="button"
            onClick={() => runAction("clear")}
            aria-label="Clear terminal"
            title="Clear terminal (Ctrl+L)"
            className="rounded p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <Trash2 size={14} />
          </button>
          <button
            type="button"
            onClick={onToggleMaximized}
            aria-label={maximized ? "Restore terminal panel" : "Maximize terminal panel"}
            title={maximized ? "Restore panel" : "Maximize panel"}
            className="rounded p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            {maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="More terminal actions"
            aria-expanded={menuOpen}
            title="More terminal actions"
            className="rounded p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <MoreHorizontal size={15} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close terminal panel"
            title="Close terminal panel"
            className="rounded p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
          >
            <X size={14} />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="More terminal actions"
              className="absolute right-8 top-9 z-30 min-w-48 rounded-md border border-line bg-surface p-1 shadow-xl dark:border-line-dark dark:bg-ink-900"
            >
              {activeSession && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleRetry(activeSession.id)
                      setMenuOpen(false)
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-graphite hover:bg-hover dark:text-mist dark:hover:bg-ink-800"
                  >
                    <RotateCw size={13} />
                    Restart active session
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleSplit()
                      setMenuOpen(false)
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-graphite hover:bg-hover dark:text-mist dark:hover:bg-ink-800"
                  >
                    <Columns2 size={13} />
                    {splitActive ? "Close split pane" : "Split right"}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      void runAction("interrupt")
                      setMenuOpen(false)
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-graphite hover:bg-hover dark:text-mist dark:hover:bg-ink-800"
                  >
                    <Ban size={13} />
                    Send Ctrl+C
                  </button>
                  <div className="my-1 h-px bg-line dark:bg-line-dark" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      handleCloseSession(activeSession.id)
                      setMenuOpen(false)
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-graphite hover:bg-hover dark:text-mist dark:hover:bg-ink-800"
                  >
                    <X size={13} />
                    Close active session
                  </button>
                </>
              )}
              <div className="my-1 h-px bg-line dark:bg-line-dark" />
              <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-subtle dark:text-faint">
                New terminal shell
              </p>
              {SHELLS.map((shell) => (
                <button
                  key={shell.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setSelectedShell(shell.id)
                    handleAddSession(shell.id)
                    setMenuOpen(false)
                  }}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-graphite hover:bg-hover dark:text-mist dark:hover:bg-ink-800"
                >
                  <SquareTerminal size={13} />
                  New {shell.label} terminal
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {searchOpen && (
        <div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-line bg-panel px-2 dark:border-line-dark dark:bg-ink-950">
          <Search size={13} className="shrink-0 text-subtle dark:text-faint" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(event) => {
              const query = event.target.value
              setSearchQuery(query)
              setActionError("")
              if (query) actionsRef.current.get(activeSessionId)?.search(query, "next")
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setSearchOpen(false)
                actionsRef.current.get(activeSessionId)?.focus()
              } else if (event.key === "Enter") {
                handleSearch(event.shiftKey ? "previous" : "next")
              }
            }}
            placeholder="Find in terminal"
            aria-label="Find in terminal output"
            className="min-w-0 flex-1 bg-transparent text-xs text-graphite outline-none placeholder:text-faint dark:text-mist"
          />
          <button
            type="button"
            onClick={() => handleSearch("previous")}
            aria-label="Previous terminal match"
            title="Previous match"
            className="rounded p-1 text-subtle hover:bg-hover dark:text-faint dark:hover:bg-ink-800"
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            onClick={() => handleSearch("next")}
            aria-label="Next terminal match"
            title="Next match"
            className="rounded p-1 text-subtle hover:bg-hover dark:text-faint dark:hover:bg-ink-800"
          >
            <ChevronDown size={14} />
          </button>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false)
              actionsRef.current.get(activeSessionId)?.focus()
            }}
            aria-label="Close terminal search"
            title="Close search"
            className="rounded p-1 text-subtle hover:bg-hover dark:text-faint dark:hover:bg-ink-800"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {(activeState.error || actionError) && (
        <div
          role="status"
          className="flex shrink-0 items-center justify-between border-b border-red-500/20 bg-red-500/10 px-3 py-1 text-[11px] text-red-600 dark:text-red-300"
        >
          <span className="truncate">{actionError || activeState.error}</span>
          {["error", "disconnected", "terminated"].includes(activeState.status) ? (
            <button
              type="button"
              onClick={() => activeSession && handleRetry(activeSession.id)}
              className="ml-2 shrink-0 font-medium underline hover:no-underline"
            >
              Retry
            </button>
          ) : null}
        </div>
      )}

      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-panel dark:bg-ink-950">
        {sessions.map((session) => {
          const tabIsActive = session.id === activeSessionId
          const splitPane = splitActive
            ? session.id === splitPair.left
              ? "left"
              : session.id === splitPair.right
                ? "right"
                : null
            : null
          return (
            <TerminalView
              key={`${session.id}-${session.retry}`}
              session={session}
              projectId={projectId}
              theme={theme}
              active={tabIsActive}
              splitPane={splitPane}
              onStateChange={onStateChange}
              onActions={onActions}
              onSelectionChange={onSelectionChange}
              onSearchRequested={handleSearchRequested}
              onActionError={handleActionError}
              onAuthenticationRequired={onAuthenticationRequired}
              onFilesChanged={onFilesChanged}
              onCwdChange={onCwdChange}
              onCommandStateChange={onCommandStateChange}
              onActivate={selectSession}
            />
          )
        })}
      </div>
    </section>
  )
}

export default memo(ProjectTerminal)
