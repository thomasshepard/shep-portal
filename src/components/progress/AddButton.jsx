import { useState } from 'react'
import { dayLabel } from '../../lib/progressMath'
import { undoToast } from './undoToast'
import { useSave } from './useSave'

const button = 'min-h-[44px] rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const CHANNELS = [['text', 'Text'], ['messenger', 'Messenger'], ['call', 'Call']]

/**
 * Logs one thing for the chosen day. With `channels` the first tap asks how, the
 * second saves. With `people` there is one button per person.
 */
export default function AddButton({ progress, date, goal, kind, label, channels = false, people = null }) {
  const { actions, today } = progress
  const [choosing, setChoosing] = useState(false)
  const [busy, save] = useSave()

  const add = (extra, name) => save(async () => {
    const row = await actions.log({ goal, kind, date, ...extra })
    setChoosing(false)
    undoToast(`${name ?? 'Added 1'} for ${date === today ? 'today' : dayLabel(date)}`, () => actions.undoLog(row.id))
  })

  if (people) {
    return (
      <div className="flex flex-wrap gap-2">
        {people.map((who) => (
          <button key={who} type="button" disabled={busy} className={button} onClick={() => add({ who }, `${who}: 1 step`)}>Add 1 for {who}</button>
        ))}
      </div>
    )
  }
  if (channels && choosing) {
    return (
      <div className="flex flex-wrap gap-2" role="group" aria-label="How?">
        {CHANNELS.map(([channel, name]) => (
          <button key={channel} type="button" disabled={busy} className={button} onClick={() => add({ channel }, `Added 1 ${name}`)}>{name}</button>
        ))}
        <button type="button" disabled={busy} className="min-h-[44px] px-3 text-sm text-slate-500" onClick={() => setChoosing(false)}>Cancel</button>
      </div>
    )
  }
  return (
    <button type="button" disabled={busy} className={button} onClick={() => (channels ? setChoosing(true) : add({}))}>
      {busy ? 'Saving…' : `Add 1 ${label}`}
    </button>
  )
}
