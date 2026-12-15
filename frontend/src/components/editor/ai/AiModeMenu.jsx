import { Check, ChevronDown, Wand2 } from "lucide-react"
import AiMenu, { menuItemClass, menuMetaClass } from "./AiMenu"
import { AI_MODES, getAiMode } from "./modes"

/**
 * Mode chip with a dropdown. Auto is the default and shows the mode inferred
 * from the prompt; picking Ask / Build / Agent pins it until "Auto" is chosen
 * again (or a new chat starts).
 */
function AiModeMenu({ mode, manualMode, detectedMode, onChange, disabled = false }) {
  const active = getAiMode(mode)
  const auto = manualMode === null
  const ActiveIcon = auto ? Wand2 : active.icon

  const trigger = (
    <>
      <ActiveIcon size={11} className="shrink-0" aria-hidden="true" />
      <span className="max-w-24 truncate">
        {auto ? `Auto · ${active.label}` : active.label}
      </span>
      <ChevronDown size={10} className="shrink-0 opacity-70" aria-hidden="true" />
    </>
  )

  return (
    <AiMenu
      label="AI mode"
      menuLabel="Choose AI mode"
      trigger={trigger}
      triggerTitle={active.permission}
      placement="top"
      disabled={disabled}
      menuClassName="w-60"
      triggerClassName={`flex min-w-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/60 disabled:cursor-not-allowed disabled:opacity-50 ${
        auto
          ? "border-brand-500/30 bg-brand-500/10 text-brand-700 hover:bg-brand-500/15 dark:text-brand-300"
          : "border-line bg-panel text-graphite hover:bg-hover dark:border-line-dark dark:bg-ink-900 dark:text-mist dark:hover:bg-ink-800"
      }`}
    >
      <button
        type="button"
        role="menuitemradio"
        aria-checked={auto}
        onClick={() => onChange(null)}
        className={menuItemClass}
      >
        <Wand2 size={12} className="shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 text-[11px] font-medium">
            Auto
            {auto && <Check size={10} aria-hidden="true" />}
          </span>
          <span className={menuMetaClass}>
            Detected from your prompt: {getAiMode(detectedMode).label}
          </span>
        </span>
      </button>

      <div className="my-1 h-px bg-line dark:bg-line-dark" role="separator" />

      {AI_MODES.map(({ id, label, icon: Icon, description }) => {
        const checked = manualMode === id
        return (
          <button
            key={id}
            type="button"
            role="menuitemradio"
            aria-checked={checked}
            onClick={() => onChange(id)}
            className={menuItemClass}
          >
            <Icon size={12} className="shrink-0 text-brand-600 dark:text-brand-300" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1 text-[11px] font-medium">
                {label}
                {checked && <Check size={10} aria-hidden="true" />}
              </span>
              <span className={menuMetaClass}>{description}</span>
            </span>
          </button>
        )
      })}
    </AiMenu>
  )
}

export default AiModeMenu