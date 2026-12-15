import { useState } from "react"
import { ChevronDown, FileCode2, FolderOpen, ShieldCheck, Sparkles } from "lucide-react"

/**
 * Collapsible context/configuration strip: what the assistant can see right
 * now (project, active file, model, mode permissions). Collapsing it does not
 * touch the conversation.
 */
function AiContextPanel({
  projectName = "",
  activeFilePath = "",
  modelName = "",
  modeMeta,
  contextReady = true,
}) {
  const [open, setOpen] = useState(false)

  const rows = [
    {
      icon: FolderOpen,
      label: "Project",
      value: projectName || "No project selected",
    },
    {
      icon: FileCode2,
      label: "Active file",
      value: activeFilePath
        ? activeFilePath
        : "No file open in the editor",
      hint: activeFilePath && !contextReady ? "Still loading" : undefined,
    },
    {
      icon: Sparkles,
      label: "Model",
      value: modelName || "Default model",
    },
    {
      icon: ShieldCheck,
      label: "Permissions",
      value: modeMeta?.permission || "Read-only",
    },
  ]

  return (
    <div className="shrink-0 border-t border-line dark:border-line-dark">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-[10px] font-medium text-subtle transition-colors hover:bg-hover hover:text-graphite focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400/60 dark:text-faint dark:hover:bg-ink-800 dark:hover:text-mist"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="shrink-0 uppercase tracking-wide">Context</span>
        </span>
        <ChevronDown
          size={12}
          aria-hidden="true"
          className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <dl className="flex flex-col gap-1 px-3 pb-2.5">
          {rows.map(({ icon: Icon, label, value, hint }) => (
            <div key={label} className="flex items-start gap-2 text-[10px]">
              <Icon
                size={11}
                className="mt-0.5 shrink-0 text-subtle dark:text-faint"
                aria-hidden="true"
              />
              <dt className="w-20 shrink-0 text-subtle dark:text-faint">{label}</dt>
              <dd className="min-w-0 flex-1 break-all text-graphite dark:text-mist">
                {value}
                {hint && (
                  <span className="ml-1 text-amber-700 dark:text-amber-300">({hint})</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

export default AiContextPanel