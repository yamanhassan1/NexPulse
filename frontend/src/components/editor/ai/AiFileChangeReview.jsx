import { AlertTriangle, Check, Loader2, RotateCcw, X } from "lucide-react"

const STATUS_META = {
  pending: { label: "Awaiting review", tone: "border-brand-500/30 bg-brand-500/10 text-brand-700 dark:text-brand-300" },
  applying: { label: "Applying…", tone: "border-brand-500/30 bg-brand-500/10 text-brand-700 dark:text-brand-300", busy: true },
  applied: { label: "Applied", tone: "border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-300" },
  rejecting: { label: "Rejecting…", tone: "border-line bg-hover text-subtle dark:border-line-dark dark:bg-ink-800 dark:text-faint", busy: true },
  rejected: { label: "Rejected", tone: "border-line bg-hover text-subtle dark:border-line-dark dark:bg-ink-800 dark:text-faint" },
  rolling_back: { label: "Rolling back…", tone: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300", busy: true },
  rolled_back: { label: "Rolled back", tone: "border-line bg-hover text-subtle dark:border-line-dark dark:bg-ink-800 dark:text-faint" },
  rollback_failed: { label: "Rollback failed", tone: "border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300" },
}

const OPERATION_META = {
  create_file: { label: "Create", tone: "bg-green-500/10 text-green-700 dark:text-green-300" },
  update_file: { label: "Update", tone: "bg-brand-500/10 text-brand-700 dark:text-brand-300" },
  delete_file: { label: "Delete", tone: "bg-red-500/10 text-red-700 dark:text-red-300" },
  move_file: { label: "Move", tone: "bg-amber-500/10 text-amber-700 dark:text-amber-300" },
}

const operationMeta = (operation) =>
  OPERATION_META[operation] ?? {
    label: String(operation || "Change").replaceAll("_", " "),
    tone: "bg-hover text-subtle dark:bg-ink-800 dark:text-faint",
  }

const statusMeta = (status) =>
  STATUS_META[status] ?? {
    label: String(status || "unknown").replaceAll("_", " "),
    tone: "border-line bg-hover text-subtle dark:border-line-dark dark:bg-ink-800 dark:text-faint",
  }

/** Counts added/removed lines in a unified diff, ignoring file headers. */
const diffStats = (diff = "") => {
  let added = 0
  let removed = 0
  for (const line of String(diff).split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added += 1
    else if (line.startsWith("-") && !line.startsWith("---")) removed += 1
  }
  return { added, removed }
}

const hasDeletions = (proposal) =>
  proposal.changes?.some((change) => change.operation === "delete_file")

/**
 * Review card for one AI change proposal. The status badge is driven by the
 * backend-reported proposal status, so a change is never shown as applied
 * before the server confirms it.
 */
function AiFileChangeReview({
  proposal,
  sending = false,
  busy = false,
  conflict = false,
  deleteConfirmed = false,
  onDeleteConfirmChange,
  onAction,
}) {
  const meta = statusMeta(proposal.status)
  const pending = proposal.status === "pending"
  const deletions = hasDeletions(proposal)

  return (
    <section
      aria-label="AI change proposal"
      className="rounded-xl border border-brand-500/25 bg-brand-500/5 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[11.5px] font-semibold text-graphite dark:text-mist">
          Proposed changes
        </h3>
        <span
          className={`flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-medium ${meta.tone}`}
        >
          {meta.busy && <Loader2 size={8} className="animate-spin" aria-hidden="true" />}
          {meta.label}
        </span>
      </div>

      {proposal.summary && (
        <p className="mt-1 text-[10.5px] leading-relaxed text-muted dark:text-mist-muted">
          {proposal.summary}
        </p>
      )}

      <div className="mt-2 flex flex-col gap-1.5">
        {(proposal.changes ?? []).map((change, index) => {
          const op = operationMeta(change.operation)
          const { added, removed } = diffStats(change.diff)
          return (
            <details
              key={`${proposal.id}-${index}`}
              className="rounded-lg bg-panel/80 dark:bg-ink-900/80"
            >
              <summary className="flex cursor-pointer items-center gap-1.5 p-2">
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide ${op.tone}`}>
                  {op.label}
                </span>
                <span className="min-w-0 flex-1 break-all text-[10px] font-medium text-graphite dark:text-mist">
                  {change.previousPath && change.previousPath !== change.path
                    ? `${change.previousPath} → ${change.path}`
                    : change.path}
                </span>
                {(added > 0 || removed > 0) && (
                  <span className="shrink-0 font-mono text-[9px]">
                    {added > 0 && <span className="text-green-700 dark:text-green-300">+{added}</span>}
                    {added > 0 && removed > 0 && " "}
                    {removed > 0 && <span className="text-red-600 dark:text-red-300">−{removed}</span>}
                  </span>
                )}
              </summary>
              {change.diff ? (
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-b-lg bg-surface p-2 font-mono text-[9px] leading-relaxed text-muted dark:bg-ink-950 dark:text-mist-muted">
                  {change.diff}
                </pre>
              ) : (
                <p className="px-2 pb-2 text-[9px] text-subtle dark:text-faint">
                  No diff available for this change.
                </p>
              )}
            </details>
          )
        })}
      </div>

      {pending && (
        <>
          {conflict && (
            <p className="mt-2 flex items-start gap-1 text-[9.5px] leading-relaxed text-amber-700 dark:text-amber-300">
              <AlertTriangle size={10} className="mt-0.5 shrink-0" aria-hidden="true" />
              The editor buffer changed or a target file has unsaved edits. Save target
              files, then review the proposal again before applying.
            </p>
          )}
          {deletions && (
            <label className="mt-2 flex cursor-pointer items-start gap-2 text-[9.5px] leading-relaxed text-red-600 dark:text-red-300">
              <input
                type="checkbox"
                checked={Boolean(deleteConfirmed)}
                onChange={(event) => onDeleteConfirmChange?.(event.target.checked)}
                className="mt-0.5 accent-red-500"
              />
              I confirm the listed file deletion
              {proposal.changes.filter((change) => change.operation === "delete_file").length === 1 ? "" : "s"}.
            </label>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              disabled={sending || busy}
              onClick={() => onAction?.(proposal, "reject")}
              className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-[10px] font-medium text-muted hover:bg-hover disabled:opacity-50 dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
            >
              <X size={10} />
              Reject
            </button>
            <button
              type="button"
              disabled={sending || busy || conflict || (deletions && !deleteConfirmed)}
              onClick={() => onAction?.(proposal, "approve")}
              className="flex items-center gap-1 rounded-lg bg-brand-600 px-2.5 py-1.5 text-[10px] font-medium text-on-brand hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check size={10} />
              Approve &amp; apply
            </button>
          </div>
        </>
      )}

      {(proposal.status === "applied" || proposal.status === "rollback_failed") && (
        <div className="mt-3 flex items-center justify-between gap-2">
          {proposal.status === "rollback_failed" && (
            <p className="text-[9.5px] text-red-600 dark:text-red-300">
              Retry if no project files changed.
            </p>
          )}
          <button
            type="button"
            disabled={sending || busy}
            onClick={() => onAction?.(proposal, "rollback")}
            className="ml-auto flex shrink-0 items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-[10px] font-medium text-muted hover:bg-hover disabled:opacity-50 dark:border-line-dark dark:text-mist-muted dark:hover:bg-ink-800"
          >
            <RotateCcw size={10} />
            {proposal.status === "applied" ? "Roll back" : "Retry rollback"}
          </button>
        </div>
      )}
    </section>
  )
}

export default AiFileChangeReview