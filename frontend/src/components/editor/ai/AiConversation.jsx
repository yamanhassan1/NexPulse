import { Sparkles } from "lucide-react"
import AiMessage from "./AiMessage"
import AiToolExecutionStatus from "./AiToolExecutionStatus"
import { getAiMode } from "./modes"

const emptyCopy = {
  ask: {
    title: "What are you working on?",
    body: "Ask about your code or get help with your project.",
  },
  build: {
    title: "Build with your project",
    body: "Generate files, add features, or scaffold from a prompt.",
  },
  agent: {
    title: "Plan and stage a task",
    body: "The agent inspects files and proposes changes you approve.",
  },
}

/**
 * Scrollable conversation workspace: empty state, messages, tool activity,
 * change proposals (via children) and errors. The end sentinel drives the
 * scroll-to-latest behaviour owned by the container.
 */
function AiConversation({
  mode = "ask",
  messages = [],
  sending = false,
  suggestedPrompts = [],
  onSelectPrompt,
  onRegenerate,
  activity = "",
  activityEvents = [],
  error = "",
  endRef,
  scrollRef,
  onScroll,
  children,
}) {
  const modeMeta = getAiMode(mode)
  const copy = emptyCopy[mode] ?? emptyCopy.ask

  return (
    <div
      ref={scrollRef}
      onScroll={onScroll}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-3"
    >
      {!messages.length && (
        <div className="mb-4 flex flex-col items-center px-2 pt-4 text-center">
          <span
            className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-2xl border border-brand-500/15 bg-brand-500/10 text-brand-600 dark:text-brand-300"
            title={modeMeta.permission}
          >
            <Sparkles size={18} aria-hidden="true" />
          </span>
          <h3 className="text-[13px] font-semibold text-graphite dark:text-mist">{copy.title}</h3>
          <p className="mt-1 max-w-56 text-[11px] leading-relaxed text-subtle dark:text-faint">
            {copy.body}
          </p>
        </div>
      )}

      {!messages.length && suggestedPrompts.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {suggestedPrompts.map(({ icon: Icon, label, prompt: value }) => (
            <button
              key={label}
              type="button"
              onClick={() => onSelectPrompt?.(value)}
              className="flex items-center gap-2 rounded-lg border border-line bg-panel px-2.5 py-2 text-left text-[11px] text-muted transition-colors hover:border-brand-500/30 hover:bg-hover hover:text-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 dark:border-line-dark dark:bg-ink-850 dark:text-mist-muted dark:hover:bg-ink-800 dark:hover:text-mist"
            >
              <Icon size={13} className="shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3" aria-live="polite">
        {messages.map((item, index) => (
          <AiMessage
            key={`${index}-${item.role}`}
            message={item}
            streaming={sending && index === messages.length - 1 && item.role === "assistant"}
            onRegenerate={
              item.role === "assistant" && index === messages.length - 1 && !sending
                ? onRegenerate
                : undefined
            }
          />
        ))}

        {children}

        <AiToolExecutionStatus activity={activity} events={activityEvents} />

        {error && (
          <p role="alert" className="text-[10.5px] leading-relaxed text-red-600 dark:text-red-300">
            {error}
          </p>
        )}
        <div ref={endRef} />
      </div>
    </div>
  )
}

export default AiConversation