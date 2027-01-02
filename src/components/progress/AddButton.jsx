import { useState } from 'react'
import { dayLabel } from '../../lib/progressMath'
import { undoToast } from './undoToast'
import { useSave } from './useSave'

const button = 'min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50'

/**
 * Logs one thing for the chosen day. With `choices` ([name, extra fields]) the first tap
 * asks which, and the second saves.
 */
export default function AddButton({ progress, date, goal, kind, label, choices = null }) {
  const { actions, today } = progress
  const [choosing, setChoosing] = useState(false)
  const [busy, save] = useSave()

  const add = (extra, name) => save(async () => {
    const row = await actions.log({ goal, kind, date, ...extra })
    setChoosing(false)
    undoToast(`Added 1: ${label}${name ? `, ${name}` : ''} for ${date === today ? 'today' : dayLabel(date)}`, () => actions.undoLog(row.id))
  })

  if (choices && choosing) {
    return (
      <div className="flex w-full flex-wrap items-center gap-2" role="group" aria-label={label}>
        <span className="text-sm text-slate-500">{label}:</span>
        {choices.map(([name, extra]) => <button key={name} type="button" disabled={busy} className={button} onClick={() => add(extra, name)}>{name}</button>)}
        <button type="button" disabled={busy} className="min-h-[44px] px-3 text-sm text-slate-500" onClick={() => setChoosing(false)}>Cancel</button>
      </div>
    )
  }
  return <button type="button" disabled={busy} className={button} onClick={() => (choices ? setChoosing(true) : add({}))}>{busy ? 'Saving…' : label}</button>
}
