import { useState } from 'react'
import { useDraft } from '../../hooks/useProgress'
import { GOALS, MAIN, dayLabel, isTargetRow, kindPlural, targetRow } from '../../lib/progressMath'
import SourceNote from './SourceNote'
import { undoToast } from './undoToast'
import { useSave } from './useSave'

const quiet = 'min-h-[44px] flex-shrink-0 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const link = 'min-h-[44px] text-sm font-semibold text-blue-600'

function TargetForm({ progress, goal, row, onClose }) {
  const { actions, today } = progress
  const [busy, save] = useSave()
  const draft = useDraft(`target:${goal.key}`, row?.target ? String(row.target) : '')
  const number = /^\d{1,3}$/.test(draft.text.trim()) ? Number(draft.text) : 0
  const valid = number >= 1 && number <= 500

  const put = (target, message) => save(async () => {
    const saved = await actions.setTarget({ goal: goal.key, row, target, activeFrom: today })
    draft.clear()
    onClose()
    undoToast(message, () => actions.setTarget({ goal: goal.key, row: saved, target: row?.target ?? 0, activeFrom: row?.activeFrom ?? '' }))
  })

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (valid) put(number, 'Target set') }} className="pb-1">
      <label className="block text-sm text-slate-500">
        How many {kindPlural(MAIN[goal.key].kind)} a week?
        {/* Focus follows his own tap on Set a target. */}
        <input type="number" inputMode="numeric" min="1" max="500" autoFocus value={draft.text} onChange={(e) => draft.set(e.target.value)} className="mt-1 min-h-[46px] w-full rounded-lg border border-slate-200 bg-white px-3 text-base text-slate-900" />
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" disabled={busy || !valid} className={quiet}>{busy ? 'Saving…' : 'Save'}</button>
        {row?.target > 0 && <button type="button" disabled={busy} className={quiet} onClick={() => put(0, 'Target removed')}>Remove</button>}
        <button type="button" className={quiet} onClick={() => { draft.clear(); onClose() }}>Cancel</button>
      </div>
    </form>
  )
}

/** One line per goal for this week. A target shows only once he sets one. */
export default function ThisWeek({ progress }) {
  const { all, summary: { week }, movesWaiting, retry } = progress
  const [setting, setSetting] = useState(null)
  const targets = all.targets?.data
  // Rows in Progress Goals that aren't one of the five weekly targets still show, as before.
  const others = (targets ?? []).filter((t) => !GOALS.some((g) => isTargetRow(t, g.key)))
  if (movesWaiting) return <p className="p-4 text-sm text-slate-500">Loading…</p>

  return (
    <ul className="divide-y divide-slate-100">
      {GOALS.map((goal) => {
        const { text, count, target } = week[goal.key]
        // A target needs the saved list first, or a second row could be made for the same goal.
        const row = targets ? targetRow(targets, goal.key) : null
        return (
          <li key={goal.key} className="px-4 py-2">
            <div className="flex min-h-[44px] items-center justify-between gap-3">
              <h3 className="font-semibold text-slate-900">{goal.label}</h3>
              {targets && setting !== goal.key && (
                <button type="button" className={link} aria-label={`${target ? 'Change target' : 'Set a target'} for ${goal.label}`} onClick={() => setSetting(goal.key)}>{target ? 'Change target' : 'Set a target'}</button>
              )}
            </div>
            {target && <div className="mb-1.5 h-2 overflow-hidden rounded bg-slate-200" aria-hidden="true"><div className="h-full bg-blue-600" style={{ width: `${Math.min(100, (count / target) * 100)}%` }} /></div>}
            <p className="break-words pb-1 text-sm text-slate-700">{text.charAt(0).toUpperCase() + text.slice(1)}</p>
            {setting === goal.key && <TargetForm progress={progress} goal={goal} row={row} onClose={() => setSetting(null)} />}
          </li>
        )
      })}
      {others.map((t) => (
        <li key={t.id} className="break-words px-4 py-3 text-sm text-slate-700"><strong className="text-slate-900">{t.measure}</strong>: {t.target || 'no number yet'} {t.per && t.per !== 'by date' ? `per ${t.per}` : ''}{t.due ? ` by ${dayLabel(t.due)}` : ''}</li>
      ))}
      {all.targets?.status === 'error' && <li className="px-4 py-2"><SourceNote source={all.targets} onRetry={retry} /></li>}
    </ul>
  )
}
