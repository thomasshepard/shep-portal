import { useState } from 'react'
import { GOALS, dayDetail, dayLabel, movedCount, shiftDate, weekdayOf } from '../../lib/progressMath'

const ROWS = ['rentals', 'deals', 'jobs'].map((k) => GOALS.find((g) => g.key === k))
const LEVELS = ['bg-slate-200', 'bg-blue-500/40', 'bg-blue-500/70', 'bg-blue-500']
const level = (n) => (n === 0 ? 0 : n < 3 ? 1 : n < 6 ? 2 : 3)

const navButton = 'min-h-[44px] px-4 rounded-lg border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40'

/**
 * Four weeks, Monday to Sunday, one row per goal. The day marks are too narrow on a
 * phone to be buttons, so the whole grid is one control: tap anywhere on it to pick
 * the day there, use the arrow keys, or use the Day before and Day after buttons.
 */
export default function DayGrid({ progress }) {
  const { summary: { counts, weeks }, today, movesFailed } = progress
  const [picked, setPicked] = useState(null)
  const first = weeks[0]
  const day = picked && picked >= first && picked <= today ? picked : today
  const move = (n) => {
    const next = shiftDate(day, n)
    if (next >= first && next <= today) setPicked(next)
  }

  const detail = dayDetail(counts, day)
  const nothing = weekdayOf(day) === 0 ? 'nothing on record. Sundays are family day and never break the streak' : 'nothing on record'
  const text = `${detail.length ? detail.join(', ') : nothing}.`
  const index = Math.round((new Date(`${day}T12:00:00Z`) - new Date(`${first}T12:00:00Z`)) / 86400000)

  function onKeyDown(e) {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]
    if (!step) return
    e.preventDefault()
    move(step)
  }

  return (
    <div>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Day"
        aria-valuemin={0}
        aria-valuemax={27}
        aria-valuenow={index}
        aria-valuetext={`${dayLabel(day)}: ${text}`}
        onKeyDown={onKeyDown}
        onClick={(e) => {
          const d = e.target.closest('[data-day]')?.dataset.day
          if (d && d <= today) setPicked(d)
        }}
        className="cursor-pointer rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        {ROWS.map((goal) => (
          <div key={goal.key} className="grid grid-cols-[56px_minmax(0,1fr)] items-center gap-2 text-sm text-slate-700">
            <span>{goal.label}</span>
            <div className="grid grid-cols-4 gap-1.5">
              {weeks.map((w) => (
                <div key={w} className="grid grid-cols-7">
                  {Array.from({ length: 7 }, (_, i) => shiftDate(w, i)).map((d) => {
                    const n = movedCount(counts, goal.key, d)
                    const future = d > today
                    return (
                      <div key={d} data-day={d} className="min-h-[44px] py-1.5 px-px flex" title={future ? undefined : `${goal.label}, ${dayLabel(d)}: ${n}`}>
                        <span className={`flex-1 rounded-sm ${future ? 'border border-slate-200' : LEVELS[level(n)]} ${d === day ? 'ring-2 ring-slate-900' : ''}`} />
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-[56px_minmax(0,1fr)] gap-2 text-xs text-slate-500">
        <span />
        <div className="grid grid-cols-4 gap-1.5">
          {weeks.map((w) => <span key={w}>{dayLabel(w, { month: 'short', day: 'numeric' })}</span>)}
        </div>
      </div>

      <p className="mt-3 min-h-[48px] text-slate-900" aria-live="polite"><strong>{dayLabel(day)}:</strong> {text}</p>
      {movesFailed && <p className="mb-2 text-sm text-amber-700">Some records couldn&apos;t be read, so days can look emptier than they were.</p>}

      <div className="flex gap-2">
        <button type="button" className={navButton} disabled={day <= first} onClick={() => move(-1)}>Day before</button>
        <button type="button" className={navButton} disabled={day >= today} onClick={() => move(1)}>Day after</button>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
        {['Nothing on record', '1 or 2', '3 to 5', '6 or more'].map((label, i) => (
          <li key={label} className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded-sm ${LEVELS[i]}`} />{label}</li>
        ))}
      </ul>
    </div>
  )
}
