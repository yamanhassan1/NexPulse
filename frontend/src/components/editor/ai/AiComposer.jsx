import { ArrowUp, CircleStop, FolderOpen } from "lucide-react"
import { forwardRef } from "react"
import AiModeMenu from "./AiModeMenu"
import AiModelSelector from "./AiModelSelector"

/**
 * Prompt composer: multiline input, mode and model dropdowns, context chip,
 * stop and send actions. Enter submits, Shift+Enter inserts a newline and
 * Escape stops the current generation.
 *
 * Mode defaults to Auto (inferred from the prompt while typing) and can be
 * pinned from the same chip. Menus open upward because the composer sits at
 * the bottom of the sidebar.
 */
const AiComposer = forwardRef(function AiComposer(
  {
    value,
    onChange,
    onSubmit,
    onStop,
    sending = false,
    disabled = false,
    mode = "ask",
    manualMode = null,
    detectedMode = "ask",
    onModeChange,
    placeholder = "",
    models = [],
    selectedModel = "",
    onModelChange,
    activeFilePath = "",
    projectName = "",
    maxLength = 4000,
  },
  textareaRef,
) {
  const canSend = Boolean(value.trim()) && !sending && !disabled
  const contextLabel = activeFilePath || projectName || "No project context"

  return (
    <div className="shrink-0 border-t border-line p-2.5 dark:border-line-dark">
      <div
        className="mb-1.5 flex items-center gap-1.5 px-0.5 text-[10px] text-subtle dark:text-faint"
        title={contextLabel}
      >
        <FolderOpen size={11} className="shrink-0" aria-hidden="true" />
        <span className="truncate">
          {projectName && (
            <span className="font-medium text-graphite dark:text-mist">{projectName}</span>
          )}
          {projectName && activeFilePath && (
            <span className="mx-0.5 opacity-60">·</span>
          )}
          {activeFilePath && <span>{activeFilePath}</span>}
          {!projectName && !activeFilePath && <span>{contextLabel}</span>}
        </span>
      </div>
      <form
        onSubmit={onSubmit}
        className="rounded-xl border border-line bg-surface p-2 transition-colors focus-within:border-brand-500/50 dark:border-line-dark dark:bg-ink-950"
      >
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault()
              if (canSend) onSubmit(event)
            }
            if (event.key === "Escape" && sending) {
              event.preventDefault()
              onStop()
            }
          }}
          rows={3}
          maxLength={maxLength}
          aria-label="Message AI assistant"
          placeholder={placeholder}
          disabled={disabled || sending}
          className="max-h-40 min-h-14 w-full resize-y bg-transparent px-1 py-0.5 text-[11.5px] leading-relaxed text-graphite outline-none placeholder:text-faint disabled:cursor-not-allowed disabled:opacity-60 dark:text-mist dark:placeholder:text-faint"
        />

        <div className="flex items-center justify-between gap-2 px-0.5 pt-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <AiModeMenu
              mode={mode}
              manualMode={manualMode}
              detectedMode={detectedMode}
              onChange={onModeChange}
              disabled={sending || disabled}
            />
            <AiModelSelector
              models={models}
              value={selectedModel}
              onChange={onModelChange}
              disabled={sending || disabled}
            />
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onStop}
              disabled={!sending}
              title="Stop generating"
              aria-label="Stop generating"
              className={`flex h-7 w-7 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800 ${
                sending ? "" : "hidden"
              }`}
            >
              <CircleStop size={12} />
            </button>
            <button
              type="submit"
              disabled={!canSend}
              title={sending ? "Wait for the current response" : "Send message"}
              aria-label="Send message"
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-600 text-on-brand transition-colors hover:bg-brand-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowUp size={15} />
            </button>
          </div>
        </div>
      </form>

      {sending && (
        <p className="mt-1.5 text-center text-[9px] text-faint">
          AI is working… press Escape to stop
        </p>
      )}
    </div>
  )
})

export default AiComposer