import { useMemo, useState } from "react"
import { Check, Loader2, Pencil, Plus, Search, Trash2, X } from "lucide-react"

const formatActivity = (value) => {
  if (!value) return ""
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
}

const rowAction =
  "rounded p-1 text-subtle transition-colors hover:bg-hover hover:text-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 disabled:cursor-not-allowed disabled:opacity-40 dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"

/**
 * Conversation history: search over the loaded pages, switch conversations,
 * rename, delete with confirmation and load older pages. Search filters what
 * the backend has returned; it never invents records.
 */
function AiHistoryPanel({
  conversations = [],
  activeId = "",
  loading = false,
  hasMore = false,
  loadingMore = false,
  disabled = false,
  onSelect,
  onNew,
  onLoadMore,
  onRename,
  onDelete,
}) {
  const [query, setQuery] = useState("")
  const [renamingId, setRenamingId] = useState(null)
  const [renameTitle, setRenameTitle] = useState("")
  const [confirmingId, setConfirmingId] = useState(null)
  const [busy, setBusy] = useState(false)

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return conversations
    return conversations.filter((item) =>
      String(item.title || "").toLowerCase().includes(term),
    )
  }, [conversations, query])

  const startRename = (conversation) => {
    setConfirmingId(null)
    setRenamingId(conversation.id)
    setRenameTitle(conversation.title || "")
  }

  const commitRename = async () => {
    const title = renameTitle.trim()
    if (!renamingId || !title) return
    setBusy(true)
    try {
      const result = await onRename?.(renamingId, title)
      if (result !== false) setRenamingId(null)
    } finally {
      setBusy(false)
    }
  }

  const commitDelete = async (id) => {
    setBusy(true)
    try {
      await onDelete?.(id)
      setConfirmingId(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-3 pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[10px] font-semibold uppercase tracking-wide text-subtle dark:text-faint">
            History
          </h3>
          <button
            type="button"
            onClick={onNew}
            disabled={disabled || loading}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium text-brand-700 transition-colors hover:bg-hover disabled:opacity-40 dark:text-brand-300 dark:hover:bg-ink-800"
          >
            <Plus size={11} />
            New chat
          </button>
        </div>
        <div className="mt-2 flex items-center gap-1.5 rounded-md border border-line bg-surface px-2 focus-within:border-brand-500/50 dark:border-line-dark dark:bg-ink-950">
          <Search size={12} className="shrink-0 text-subtle dark:text-faint" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="min-w-0 flex-1 bg-transparent py-1.5 text-[11px] text-graphite outline-none placeholder:text-faint dark:text-mist"
          />
        </div>
      </div>

      <div className="mt-2 flex-1 overflow-y-auto px-3 pb-3">
        {loading ? (
          <p className="flex items-center gap-2 py-4 text-[11px] text-subtle dark:text-faint">
            <Loader2 size={12} className="animate-spin" aria-hidden="true" />
            Loading conversations…
          </p>
        ) : visible.length === 0 ? (
          <p className="py-4 text-[11px] leading-relaxed text-subtle dark:text-faint">
            {conversations.length ? "No matches." : "No conversations yet."}
          </p>
        ) : (
          <ul className="flex flex-col gap-0.5" aria-label="Conversations">
            {visible.map((conversation) => {
              const active = conversation.id === activeId
              const renaming = renamingId === conversation.id
              const confirming = confirmingId === conversation.id
              const activity = formatActivity(conversation.updatedAt)

              return (
                <li key={conversation.id}>
                  {renaming ? (
                    <div className="flex items-center gap-1 rounded-md border border-line bg-surface p-1 dark:border-line-dark dark:bg-ink-950">
                      <input
                        autoFocus
                        maxLength={100}
                        value={renameTitle}
                        onChange={(event) => setRenameTitle(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") commitRename()
                          if (event.key === "Escape") setRenamingId(null)
                        }}
                        aria-label="Conversation title"
                        className="min-w-0 flex-1 bg-transparent px-1 text-[11px] text-graphite outline-none dark:text-mist"
                      />
                      <button
                        type="button"
                        onClick={commitRename}
                        disabled={busy || !renameTitle.trim()}
                        aria-label="Save title"
                        title="Save title"
                        className={rowAction}
                      >
                        <Check size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        aria-label="Cancel rename"
                        title="Cancel"
                        className={rowAction}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ) : (
                    <div
                      className={`group flex items-center gap-1 rounded-md px-1.5 py-1 transition-colors ${
                        active
                          ? "bg-brand-500/10 text-graphite dark:bg-ink-800 dark:text-mist"
                          : "text-muted hover:bg-hover dark:text-mist-muted dark:hover:bg-ink-800"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelect?.(conversation.id)}
                        disabled={disabled || loading}
                        aria-current={active ? "true" : undefined}
                        className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60"
                      >
                        <span className="block truncate text-[11px] font-medium">
                          {conversation.title || "Untitled conversation"}
                        </span>
                        {(conversation.mode || activity) && (
                          <span className="block truncate text-[9px] text-subtle dark:text-faint">
                            {[conversation.mode, activity].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => startRename(conversation)}
                        disabled={busy || disabled}
                        aria-label={`Rename ${conversation.title || "conversation"}`}
                        title="Rename"
                        className={`${rowAction} opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
                      >
                        <Pencil size={11} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingId(conversation.id)}
                        disabled={busy || disabled}
                        aria-label={`Delete ${conversation.title || "conversation"}`}
                        title="Delete"
                        className={`${rowAction} opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-red-600 dark:hover:text-red-300`}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  )}
                  {confirming && (
                    <div
                      role="alertdialog"
                      aria-label="Confirm conversation deletion"
                      className="mt-1 rounded-md border border-red-500/30 bg-red-500/5 p-2"
                    >
                      <p className="text-[10px] leading-relaxed text-red-700 dark:text-red-300">
                        Delete this conversation and its pending proposals? Roll back
                        applied changes first.
                      </p>
                      <div className="mt-1.5 flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmingId(null)}
                          className="rounded-md border border-line px-2 py-0.5 text-[10px] text-muted hover:bg-hover dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => commitDelete(conversation.id)}
                          disabled={busy}
                          className="rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-red-500 disabled:opacity-50"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        {hasMore && !loading && (
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore || disabled}
            className="mt-2 text-left text-[10px] text-brand-700 transition-colors hover:underline disabled:opacity-50 dark:text-brand-300"
          >
            {loadingMore ? "Loading older conversations…" : "Load older conversations"}
          </button>
        )}
      </div>
    </div>
  )
}

export default AiHistoryPanel