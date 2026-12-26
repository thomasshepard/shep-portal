import { useState } from 'react'
import { GOALS, callKey, dayLabel, lastWeeks, shiftDate, uniqueCalls } from '../../lib/progressMath'
import SourceNote from './SourceNote'
import { undoToast } from './undoToast'
import { useSave } from './useSave'
import WeekBars from './WeekBars'

const SHOWN = 3
const button = 'min-h-[44px] rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50'

function UnsortedCall({ call, actions }) {
  const [busy, save] = useSave()
  const [named, setNamed] = useState(false)
  const time = new Date(call.recordedAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago' })

  const sort = (goal, label) => save(async () => {
    const row = await actions.sortCall(call, goal)
    undoToast(goal === 'none' ? 'Call set aside' : `Call counted for ${label}`, () => actions.undoLog(row.id))
  })

  return (
    <li className="space-y-2 py-3 first:pt-0 last:pb-0">
      <p className="text-sm text-slate-700">
        <span className="font-semibold text-slate-900">{dayLabel(call.day)}, {time}</span> · {call.minutes < 1 ? 'under a minute' : `${Math.round(call.minutes)} min`}
      </p>
      {/* A call's name can hold a person's name, so it shows only when asked for. */}
      {named
        ? <p className="break-words text-sm text-slate-500">{call.title || 'This call has no name'}</p>
        : <button type="button" className="min-h-[44px] text-sm font-medium text-blue-600" onClick={() => setNamed(true)}>Which call was this?</button>}
      <div className="flex flex-wrap gap-2">
        {GOALS.map((g) => <button key={g.key} type="button" disabled={busy} className={button} onClick={() => sort(g.key, g.label)}>{g.label}</button>)}
        <button type="button" disabled={busy} className={button} onClick={() => sort('none')}>None</button>
      </div>
    </li>
  )
}

/** Recorded calls: how many, and which goal each one was for. Unsorted calls move no goal. */
export default function CallSorter({ progress }) {
  const { all, today, actions, retry } = progress
  const [more, setMore] = useState(false)
  const source = all.calls
  if (!source?.data) {
    return source?.status === 'error' ? <SourceNote source={source} onRetry={retry} /> : <p className="text-sm text-slate-500">Loading…</p>
  }

  const weeks = lastWeeks(today)
  const calls = uniqueCalls(source.data).filter((c) => c.day >= weeks[0] && c.day <= today)
  const perWeek = weeks.map((w) => calls.filter((c) => c.day >= w && c.day <= shiftDate(w, 6)).length)
  // Without the log there is no telling which calls are sorted, so none are offered twice.
  const sorted = all.log?.data ? new Set(all.log.data.map((r) => r.key)) : null
  const unsorted = sorted ? calls.filter((c) => !sorted.has(callKey(c.recordedAt))) : []

  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-900">Recorded calls</p>
          <p className="text-3xl font-bold tabular-nums text-slate-900">{perWeek[3]} <span className="text-sm font-normal text-slate-500">this week</span></p>
        </div>
        <WeekBars weeks={weeks} values={perWeek} />
      </div>
      <SourceNote source={source} onRetry={retry} />
      <p className="text-sm text-slate-500">Only calls your phone recorded. A call counts for a goal once you sort it.</p>
      {sorted && (unsorted.length ? (
        <>
          <p className="text-sm font-semibold text-slate-900">{unsorted.length} to sort</p>
          <ul className="divide-y divide-slate-100">
            {(more ? unsorted : unsorted.slice(0, SHOWN)).map((c) => <UnsortedCall key={c.recordedAt} call={c} actions={actions} />)}
          </ul>
          {unsorted.length > SHOWN && (
            <button type="button" className={button} onClick={() => setMore((m) => !m)}>{more ? 'Show fewer' : `Show ${unsorted.length - SHOWN} more`}</button>
          )}
        </>
      ) : <p className="text-sm text-slate-500">Every recorded call is sorted.</p>)}
    </div>
  )
}
