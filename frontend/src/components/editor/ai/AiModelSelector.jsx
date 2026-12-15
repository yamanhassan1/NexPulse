import { Check, ChevronDown, Sparkles } from "lucide-react"
import AiMenu, { menuItemClass, menuMetaClass } from "./AiMenu"

/**
 * Model picker for the composer. Only models reported by the AI service are
 * listed; when the list is unavailable the menu falls back to the server
 * default instead of offering something that cannot be used.
 */
function AiModelSelector({ models = [], value, onChange, disabled = false }) {
  const selected = models.find((entry) => entry.id === value)
  const label = selected?.name || "Default model"

  const trigger = (
    <>
      <Sparkles size={10} className="shrink-0" aria-hidden="true" />
      <span className="max-w-28 truncate">{label}</span>
      <ChevronDown size={10} className="shrink-0 opacity-70" aria-hidden="true" />
    </>
  )

  return (
    <AiMenu
      label="AI model"
      menuLabel="Choose AI model"
      trigger={trigger}
      triggerTitle={selected?.provider ? `${selected.provider} · ${selected.name}` : "Default AI model"}
      placement="top"
      disabled={disabled}
      menuClassName="w-56"
      triggerClassName="flex min-w-0 items-center gap-1 rounded-md border border-line bg-panel px-1.5 py-0.5 text-[10px] text-graphite transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 disabled:cursor-not-allowed disabled:opacity-50 dark:border-line-dark dark:bg-ink-900 dark:text-mist dark:hover:bg-ink-800"
    >
      <button
        type="button"
        role="menuitemradio"
        aria-checked={!value}
        onClick={() => onChange("")}
        className={menuItemClass}
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-[11px] font-medium">
            Default model
            {!value && <Check size={10} aria-hidden="true" />}
          </span>
          <span className={menuMetaClass}>The model the service picks</span>
        </span>
      </button>

      {models.length > 0 && (
        <div className="my-1 h-px bg-line dark:bg-line-dark" role="separator" />
      )}

      <div className="max-h-56 overflow-y-auto">
        {models.map((entry) => {
          const checked = entry.id === value
          return (
            <button
              key={entry.id}
              type="button"
              role="menuitemradio"
              aria-checked={checked}
              onClick={() => onChange(entry.id)}
              className={menuItemClass}
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 text-[11px] font-medium">
                  <span className="truncate">{entry.name}</span>
                  {checked && <Check size={10} className="shrink-0" aria-hidden="true" />}
                </span>
                {entry.provider && <span className={menuMetaClass}>{entry.provider}</span>}
              </span>
            </button>
          )
        })}
      </div>

      {!models.length && (
        <p className="px-2 py-1.5 text-[9.5px] leading-relaxed text-subtle dark:text-faint">
          No models reported by the AI service.
        </p>
      )}
    </AiMenu>
  )
}

export default AiModelSelector