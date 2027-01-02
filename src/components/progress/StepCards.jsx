import { useState } from 'react'
import { Check, ExternalLink } from 'lucide-react'
import { useDraft } from '../../hooks/useProgress'
import { bestTimeMinutes, dayLabel, isLate, webLink } from '../../lib/progressMath'
import { dayWord, useStepActions } from './useStepActions'

export const leadCard = 'rounded-xl border-2 border-blue-600 bg-white p-4 shadow-sm'
const quiet = 'min-h-[44px] flex-auto rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50'
const big = 'flex min-h-[52px] w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 text-base font-bold text-white disabled:opacity-50'
const link = 'inline-flex min-h-[44px] items-center gap-1 text-left text-sm font-semibold text-blue-600 disabled:opacity-50'
const field = 'mt-1 w-full min-w-0 min-h-[46px] rounded-lg border border-slate-200 bg-white px-3 text-base text-slate-900 placeholder:text-slate-400'

function Chips({ step, clock }) {
  const late = isLate(step, clock.today)
  const waits = (bestTimeMinutes(step.bestTime) ?? 0) > clock.minutes
  return (
    <>
      {late && <span className="rounded bg-amber-100 px-1.5 text-xs font-semibold leading-5 text-amber-800">Late, was set for {dayLabel(step.when)}</span>}
      {waits && <span className="rounded bg-slate-100 px-1.5 text-xs font-semibold leading-5 text-slate-600">Best from {step.bestTime.trim()}</span>}
    </>
  )
}

function Week({ progress, goal }) {
  if (progress.movesWaiting) return null
  const { text, low } = progress.summary.week[goal.key]
  return <p className={`mt-1 break-words text-sm ${low ? 'text-amber-700' : 'text-slate-500'}`}>This week: {text}</p>
}

function OpenLink({ step, className }) {
  const href = webLink(step.link)
  if (!href) return null
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open: ${step.text}`} className={className}>
      Open <ExternalLink size={14} aria-hidden="true" />
    </a>
  )
}

/** Other open steps for the same goal. They stay in view until he drops them. */
function Extras({ steps, act }) {
  return steps.map((step) => (
    <div key={step.id} className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
      <p className="break-words">You also have this open: {step.text}</p>
      <button type="button" disabled={act.busy} className={`${quiet} mt-2`} onClick={() => act.drop(step)}>Drop this one</button>
    </div>
  ))
}

function TextField({ label, draft, autoFocus = false }) {
  return (
    <label className="block text-sm font-semibold text-slate-500">
      {label}
      {/* Focus follows his own tap on Change or Type my own, never a page load. */}
      <input className={field} value={draft.text} onChange={(e) => draft.set(e.target.value)} placeholder="One small, specific step" maxLength={200} autoComplete="off" autoFocus={autoFocus} />
    </label>
  )
}

function ChangeForm({ step, act, onClose }) {
  const draft = useDraft(`change:${step.id}`, step.text)
  const text = draft.text.trim()
  async function submit(e) {
    e.preventDefault()
    if (text && await act.reword(step, text)) { draft.clear(); onClose() }
  }
  return (
    <form onSubmit={submit} className="mt-3">
      <TextField label="Change this step" draft={draft} autoFocus />
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" disabled={act.busy || !text} className={quiet}>{act.busy ? 'Saving…' : 'Save'}</button>
        <button type="button" className={quiet} onClick={() => { draft.clear(); onClose() }}>Cancel</button>
      </div>
    </form>
  )
}

/** The one step to do now. */
export function LeadCard({ progress, entry }) {
  const { actions, clock, today } = progress
  const { goal, open: step, extraOpen } = entry
  const act = useStepActions(progress)
  const [changing, setChanging] = useState(false)
  return (
    <div className={leadCard}>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="font-semibold text-slate-900">{goal.label}</span>
        <Chips step={step} clock={clock} />
      </p>
      {changing ? <ChangeForm step={step} act={act} onClose={() => setChanging(false)} /> : (
        <>
          <p className="my-1.5 break-words text-xl font-bold leading-snug text-slate-900">{step.text}</p>
          {step.why && <p className="break-words text-sm text-slate-700">{step.why}</p>}
          <Week progress={progress} goal={goal} />
          <button type="button" disabled={act.busy} className={`${big} mt-3`} onClick={() => act.done(entry)}>
            <Check size={20} strokeWidth={3} aria-hidden="true" />{act.busy ? 'Saving…' : 'Done'}
          </button>
          <div className="mt-2 flex flex-wrap gap-2">
            <OpenLink step={step} className={`${quiet} inline-flex items-center justify-center gap-1`} />
            <button type="button" disabled={act.busy} className={quiet} onClick={() => act.moveTo(step, act.next)}>
              {isLate(step, today) ? `Move to ${act.nextWord}` : 'Not today'}
            </button>
            {/* It also goes first, so the list can't reorder under him while he types. */}
            <button type="button" disabled={act.busy} className={quiet} onClick={() => { actions.keepFirst(step.id, today); setChanging(true) }}>Change</button>
          </div>
        </>
      )}
      <Extras steps={extraOpen} act={act} />
    </div>
  )
}

/** After Done: take the suggestion, type a step, or leave it to the night update. */
export function AskCard({ progress, entry }) {
  const { actions, today } = progress
  const { goal, suggested } = entry
  const act = useStepActions(progress)
  const draft = useDraft(`next:${goal.key}`)
  const text = draft.text.trim()
  const addMine = async (day) => { if (await act.add(goal, text, day)) draft.clear() }
  return (
    <div className={leadCard}>
      <p className="text-sm font-semibold text-emerald-700">{goal.label}: done</p>
      <p className="my-1.5 text-xl font-bold leading-snug text-slate-900">What&apos;s next for {goal.label}?</p>
      {suggested && (
        <>
          <div className="mt-2 rounded-lg bg-slate-100 p-3">
            <p className="text-sm text-slate-500">Suggested</p>
            <p className="break-words font-semibold text-slate-900">{suggested.text}</p>
            {suggested.why && <p className="break-words text-sm text-slate-700">{suggested.why}</p>}
          </div>
          <button type="button" disabled={act.busy} className={`${big} mt-3`} onClick={() => act.accept([suggested], act.next)}>Use this for {act.nextWord}</button>
        </>
      )}
      <form className="mt-3" onSubmit={(e) => { e.preventDefault(); if (text) addMine(act.next) }}>
        <TextField label={suggested ? 'Or type your own' : 'Type the next step'} draft={draft} />
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="submit" disabled={act.busy || !text} className={quiet}>Save mine for {act.nextWord}</button>
          <button type="button" disabled={act.busy || (!text && !suggested)} className={quiet} onClick={() => (text ? addMine(today) : act.accept([suggested], today))}>
            {text ? 'Do mine today' : 'Do it today'}
          </button>
        </div>
      </form>
      <button type="button" className={link} onClick={actions.skipAsk}>Skip, let the night update choose</button>
    </div>
  )
}

function Tick({ step, done, busy, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-pressed={done}
      aria-label={`${done ? 'Reopen' : 'Mark done'}: ${step.text}`}
      className={`grid h-11 w-11 flex-shrink-0 place-items-center rounded-full border-2 disabled:opacity-50 ${
        done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-400 text-transparent hover:border-emerald-600'
      }`}
    >
      <Check size={20} strokeWidth={3} aria-hidden="true" />
    </button>
  )
}

/** A step that waits its turn. */
export function StepRow({ progress, entry, compact = false }) {
  const { actions, clock, today } = progress
  const { goal, open: step, extraOpen } = entry
  const act = useStepActions(progress)
  return (
    <li className="flex gap-3 p-3">
      <Tick step={step} done={false} busy={act.busy} onClick={() => act.done(entry)} />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold text-slate-900">{goal.label}</span>
          <Chips step={step} clock={clock} />
        </p>
        <p className="break-words font-semibold leading-snug text-slate-900">{step.text}</p>
        {step.why && !compact && <p className="mt-0.5 break-words text-sm text-slate-700">{step.why}</p>}
        <Week progress={progress} goal={goal} />
        {!compact && <div className="flex flex-wrap gap-x-5">
          <button type="button" className={link} aria-label={`Do this first: ${step.text}`} onClick={() => actions.putFirst(step.id, today)}>Do this first</button>
          <OpenLink step={step} className={link} />
        </div>}
        <Extras steps={extraOpen} act={act} />
      </div>
    </li>
  )
}

/** A goal with nothing set for today. */
export function EmptyRow({ progress, entry }) {
  const { today } = progress
  const { goal, suggested } = entry
  const act = useStepActions(progress)
  const draft = useDraft(`today:${goal.key}`)
  const [typing, setTyping] = useState(Boolean(draft.text))
  const text = draft.text.trim()
  async function submit(e) {
    e.preventDefault()
    if (text && await act.add(goal, text, today)) draft.clear()
  }
  return (
    <li className="p-3">
      <p className="text-sm text-slate-500"><span className="font-semibold text-slate-900">{goal.label}</span> Nothing set for today</p>
      {suggested && (
        <>
          <p className="break-words font-semibold leading-snug text-slate-900">{suggested.text}</p>
          <p className="break-words text-sm text-slate-700">Suggested.{suggested.why && ` ${suggested.why}`}</p>
        </>
      )}
      {!suggested || typing ? (
        <form onSubmit={submit} className="mt-2">
          <TextField label="Type your own" draft={draft} autoFocus={typing && !draft.text} />
          <button type="submit" disabled={act.busy || !text} className={`${quiet} mt-2`}>{act.busy ? 'Saving…' : 'Set for today'}</button>
        </form>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" disabled={act.busy} className={quiet} onClick={() => act.accept([suggested], today)}>Use it</button>
          <button type="button" className={quiet} onClick={() => setTyping(true)}>Type my own</button>
        </div>
      )}
    </li>
  )
}

/** One button for a day with nothing set and a suggestion for every goal or some of them. */
export function UseAll({ progress, entries }) {
  const act = useStepActions(progress)
  const steps = entries.map((e) => e.suggested).filter(Boolean)
  if (steps.length < 2) return null
  return <button type="button" disabled={act.busy} className={big} onClick={() => act.accept(steps, progress.today)}>Use these {steps.length}</button>
}

/** A goal finished today, with what is lined up after it. */
export function DoneRow({ progress, entry, onPick }) {
  const { today } = progress
  const { doneToday, goal, later, open } = entry
  const act = useStepActions(progress)
  return doneToday.map((step, i) => (
    <li key={step.id} className="flex gap-3 p-3">
      <Tick step={step} done busy={act.busy} onClick={() => act.reopen(step)} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900">{goal.label}</p>
        <p className="break-words leading-snug text-slate-500 line-through">{step.text}</p>
        {i === doneToday.length - 1 && !open && (later
          ? <p className="mt-0.5 break-words text-sm text-slate-700"><span className="capitalize">{dayWord(later.when, today)}</span>: {later.text}</p>
          : onPick && <button type="button" className={link} onClick={() => onPick(goal.key)}>Pick the next step</button>)}
      </div>
    </li>
  ))
}

/** A step held for a later day. */
export function MovedRow({ progress, entry }) {
  const { today } = progress
  const { goal, later } = entry
  const act = useStepActions(progress)
  return (
    <li className="p-3">
      <p className="text-sm text-slate-500"><span className="font-semibold text-slate-900">{goal.label}</span> <span className="capitalize">{dayWord(later.when, today)}</span></p>
      <p className="break-words font-semibold leading-snug text-slate-900">{later.text}</p>
      <button type="button" disabled={act.busy} className={link} onClick={() => act.moveTo(later, today)}>Do it today after all</button>
    </li>
  )
}
