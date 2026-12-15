import { AlertTriangle, Check, Loader2, RotateCcw, Wrench } from "lucide-react"

const ICON_BY_TYPE = {
  start: Loader2,
  retry: RotateCcw,
  tool: Wrench,
  success: Check,
  proposal: Wrench,
  error: AlertTriangle,
  cancelled: AlertTriangle,
}

const TONE_BY_TYPE = {
  error: "text-red-600 dark:text-red-300",
  cancelled: "text-amber-700 dark:text-amber-300",
  success: "text-green-700 dark:text-green-300",
}

/**
 * Live tool/progress feed for the current turn. Shows the current activity
 * line plus the recent event log so multi-step Agent runs are legible.
 */
function AiToolExecutionStatus({ activity = "", events = [] }) {
  if (!activity && !events.length) return null

  return (
    <div aria-label="AI task progress" className="flex flex-col gap-1">
      {activity && (
        <p className="flex items-center gap-1.5 text-[10px] font-medium text-graphite dark:text-mist">
          <Loader2 size={11} className="animate-spin text-brand-600 dark:text-brand-300" aria-hidden="true" />
          {activity}
        </p>
      )}
      {events.length > 0 && (
        <ol className="flex flex-col gap-0.5">
          {events.map((event, index) => {
            const Icon = ICON_BY_TYPE[event.type] ?? Check
            const tone =
              TONE_BY_TYPE[event.type] ?? "text-subtle dark:text-faint"
            return (
              <li
                key={`${index}-${event.message}`}
                className={`flex items-start gap-1.5 text-[9px] leading-relaxed ${tone}`}
              >
                <Icon size={9} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{event.message}</span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

export default AiToolExecutionStatus