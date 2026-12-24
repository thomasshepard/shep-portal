import { useState } from 'react'
import { Check } from 'lucide-react'
import { dayLabel } from '../../lib/progressMath'
import { undoToast } from './undoToast'
import { useSave } from './useSave'

const quiet = 'min-h-[44px] px-3 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50'

function Tick({ step, done, busy, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-pressed={done}
      aria-label={`${done ? 'Reopen' : 'Mark done'}: ${step.text}`}
      className={`w-11 h-11 flex-shrink-0 rounded-full border-2 grid place-items-center disabled:opacity-50 ${
        done ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-slate-400 text-transparent hover:border-emerald-600'
      }`}
    >
      <Check size={20} strokeWidth={3} />
    </button>
  )
}

function StepForm({ goal, actions, prompt }) {
  const [text, setText] = useState('')
  const [why, setWhy] = useState('')
  const [when, setWhen] = useState('')
  const [busy, save] = useSave()

  async function submit(e) {
    e.preventDefault()
    if (!text.trim()) return
    const ok = await save(() => actions.addStep({ goal: goal.key, text: text.trim(), why: why.trim(), when }))
    if (ok) { setText(''); setWhy(''); setWhen('') }
  }

  const field = 'w-full min-w-0 min-h-[44px] rounded-lg border border-slate-200 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400'
  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="block text-sm text-slate-500">
        {prompt}
        <input className={`${field} mt-1`} value={text} onChange={(e) => setText(e.target.value)} placeholder="One small, specific step" maxLength={200} />
      </label>
      {text.trim() && (
        <>
          <input className={field} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why it matters (optional)" aria-label="Why it matters" maxLength={200} />
          <div className="flex gap-2">
            <input type="date" className={field} value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Day (optional)" />
            <button type="submit" disabled={busy} className="min-h-[44px] flex-shrink-0 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </>
      )}
    </form>
  )
}

function GoalStep({ entry, actions, today, compact }) {
  const { goal, open, extraOpen, suggested, doneToday } = entry
  const [busy, save] = useSave()
  const change = (step, status, message) => save(async () => {
    const before = step.status
    await actions.setStep(step.id, status)
    undoToast(message, () => actions.setStep(step.id, before))
  })

  const shown = open ? [open] : doneToday.slice(-1)
  if (compact && !shown.length) return null

  return (
    <li className="py-3 first:pt-0 last:pb-0 space-y-3">
      {shown.map((step) => {
        const done = step.status === 'Done'
        const late = !done && step.when && step.when < today
        return (
          <div key={step.id} className="flex gap-3">
            <Tick step={step} done={done} busy={busy} onClick={() => change(step, done ? 'Open' : 'Done', done ? 'Step reopened' : `${goal.label}: step done`)} />
            <div className="min-w-0">
              <p className="text-sm text-slate-500">
                <span className="font-semibold text-slate-900">{goal.label}</span>
                {step.when && <span className={late ? 'text-amber-700' : ''}> {step.when === today ? 'Today' : dayLabel(step.when)}</span>}
              </p>
              <p className={`break-words font-medium ${done ? 'line-through text-slate-500' : 'text-slate-900'}`}>{step.text}</p>
              {!compact && !done && step.why && <p className="break-words text-sm text-slate-500">{step.why}</p>}
            </div>
          </div>
        )
      })}

      {!compact && !shown.length && <p className="text-sm font-semibold text-slate-900">{goal.label}</p>}

      {!compact && extraOpen.map((step) => (
        <div key={step.id} className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          <p className="break-words">You also have this open: {step.text}</p>
          <button type="button" disabled={busy} className={`${quiet} mt-2`} onClick={() => change(step, 'Dropped', 'Step dropped')}>Drop this one</button>
        </div>
      ))}

      {!compact && suggested.map((step) => (
        <div key={step.id} className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          <p className="break-words"><span className="font-semibold text-slate-900">Suggested:</span> {step.text}</p>
          {step.why && <p className="break-words">{step.why}</p>}
          <div className="mt-2 flex gap-2">
            <button type="button" disabled={busy} className={quiet} onClick={() => change(step, 'Open', 'Step kept')}>Keep it</button>
            <button type="button" disabled={busy} className={quiet} onClick={() => change(step, 'Dropped', 'Step dropped')}>Drop it</button>
          </div>
        </div>
      ))}

      {!compact && !open && (
        <StepForm goal={goal} actions={actions} prompt={doneToday.length ? 'What is the next step for this goal?' : 'What is the one next step?'} />
      )}
    </li>
  )
}

/** One next step per goal. `compact` (the Dashboard card) shows only steps and their ticks. */
export default function NextSteps({ progress, compact = false }) {
  const { summary, actions, today } = progress
  return (
    <ul className="divide-y divide-slate-100">
      {summary.byGoal.map((entry) => (
        <GoalStep key={entry.goal.key} entry={entry} actions={actions} today={today} compact={compact} />
      ))}
    </ul>
  )
}
