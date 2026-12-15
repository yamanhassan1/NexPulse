import { useState } from "react"
import { Check, Copy, Loader2, RotateCcw } from "lucide-react"
import AiMarkdown from "../AiMarkdown"

const actionButton =
  "rounded p-0.5 text-subtle transition-colors hover:bg-hover hover:text-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"

/**
 * One chat turn. User prompts are compact right-aligned bubbles; assistant
 * replies are readable Markdown panels with hover-revealed copy/regenerate
 * actions. Timestamps are intentionally left out to keep the thread quiet.
 */
function AiMessage({ message, streaming = false, onRegenerate }) {
  const [copied, setCopied] = useState(false)
  const isUser = message.role === "user"
  const content = typeof message.content === "string" ? message.content : ""

  const copyMessage = async () => {
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      /* clipboard unavailable; the text can still be selected */
    }
  }

  if (isUser) {
    return (
      <div className="max-w-[95%] self-end break-words rounded-xl rounded-br-sm bg-brand-600 px-3 py-2 text-[11.5px] leading-relaxed text-on-brand">
        <p className="whitespace-pre-wrap">{content}</p>
      </div>
    )
  }

  const thinking = streaming && !content.trim()

  return (
    <div
      aria-busy={streaming}
      className="group max-w-[95%] self-start break-words rounded-xl rounded-bl-sm border border-line bg-panel px-3 py-2 text-graphite dark:border-line-dark dark:bg-ink-850 dark:text-mist"
    >
      {thinking ? (
        <p className="flex items-center gap-2 text-[11px] text-subtle dark:text-faint">
          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
          Thinking…
        </p>
      ) : (
        <AiMarkdown content={content} />
      )}

      {!streaming && content && (
        <div className="mt-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <button
            type="button"
            onClick={copyMessage}
            aria-label={copied ? "Message copied" : "Copy message"}
            title={copied ? "Copied" : "Copy message"}
            className={actionButton}
          >
            {copied ? <Check size={11} /> : <Copy size={11} />}
          </button>
          {onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              aria-label="Regenerate response"
              title="Regenerate response"
              className={actionButton}
            >
              <RotateCcw size={11} />
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default AiMessage