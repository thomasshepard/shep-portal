import { dayLabel } from '../../lib/progressMath'

/** Four weekly bars, this week last. `values` holds a number, or null when nothing is on record. */
export default function WeekBars({ weeks, values, suffix = '' }) {
  const max = Math.max(1, ...values.map((v) => v ?? 0))
  const name = (w) => dayLabel(w, { month: 'short', day: 'numeric' })
  return (
    <div
      role="img"
      aria-label={`Last four weeks: ${weeks.map((w, i) => `week of ${name(w)}, ${values[i] == null ? 'no record' : `${values[i]}${suffix}`}`).join('; ')}`}
      className="grid w-32 flex-shrink-0 grid-cols-4 items-end gap-1.5"
    >
      {values.map((v, i) => {
        const now = i === values.length - 1
        return (
          <div key={weeks[i]} title={`Week of ${name(weeks[i])}: ${v == null ? 'no record' : `${v}${suffix}`}`} className={`grid justify-items-center gap-0.5 text-xs tabular-nums ${now ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>
            <span>{v == null ? '' : `${v}${suffix}`}</span>
            <span className={`w-5 rounded-t ${now ? 'bg-blue-500' : 'bg-blue-500/40'}`} style={{ height: v ? Math.max(3, (v / max) * 44) : 2 }} />
          </div>
        )
      })}
    </div>
  )
}
