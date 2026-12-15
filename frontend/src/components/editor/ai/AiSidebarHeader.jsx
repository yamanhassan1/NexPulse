import { Bot, ChevronsLeftRight, ChevronsRight, History, Plus, X } from "lucide-react"

const iconButton =
  "rounded-md p-1.5 text-subtle transition-colors hover:bg-hover hover:text-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 disabled:cursor-not-allowed disabled:opacity-40 dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"

/**
 * Compact identity + actions row. Every icon-only control has both a tooltip
 * (title) and an accessible label.
 */
function AiSidebarHeader({
  projectName = "",
  onNewConversation,
  onToggleHistory,
  historyOpen = false,
  onCycleWidth,
  onCollapse,
  onClose,
  newDisabled = false,
}) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-line px-3 dark:border-line-dark">
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-600 dark:text-brand-300">
          <Bot size={16} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-[12.5px] font-semibold text-graphite dark:text-mist">
            NexPulse AI
          </h2>
          <p className="truncate text-[10px] text-subtle dark:text-faint">
            {projectName || "No project selected"}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onNewConversation}
          disabled={newDisabled}
          aria-label="Start a new conversation"
          title="New conversation"
          className={iconButton}
        >
          <Plus size={14} />
        </button>
        <button
          type="button"
          onClick={onToggleHistory}
          aria-label={historyOpen ? "Hide conversation history" : "Show conversation history"}
          aria-pressed={historyOpen}
          title={historyOpen ? "Hide history" : "Conversation history"}
          className={`${iconButton} ${historyOpen ? "bg-hover text-graphite dark:bg-ink-800 dark:text-mist" : ""}`}
        >
          <History size={14} />
        </button>
        <button
          type="button"
          onClick={onCycleWidth}
          aria-label="Cycle sidebar width"
          title="Cycle width: compact, normal, expanded"
          className={`${iconButton} hidden sm:inline-flex`}
        >
          <ChevronsLeftRight size={14} />
        </button>
        <button
          type="button"
          onClick={onCollapse}
          aria-label="Collapse AI sidebar"
          title="Collapse sidebar"
          className={`${iconButton} hidden sm:inline-flex`}
        >
          <ChevronsRight size={14} />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close AI chat"
          title="Close AI chat"
          className={iconButton}
        >
          <X size={14} />
        </button>
      </div>
    </header>
  )
}

export default AiSidebarHeader