import { useEffect, useRef } from 'react'
import { GOALS } from '../../lib/progressMath'
import { AskCard, DoneRow, EmptyRow, LeadCard, MovedRow, StepRow, UseAll, leadCard } from './StepCards'
import { dayWord, useStepActions } from './useStepActions'

const list = 'divide-y divide-slate-100 rounded-xl border border-slate-100 bg-white shadow-sm'
const Label = ({ children }) => <h2 className="mb-2 mt-5 text-sm font-semibold text-slate-500">{children}</h2>

function AllDone({ progress }) {
  const { summary: { byGoal, score } } = progress
  const { next, nextWord } = useStepActions(progress)
  const set = byGoal.filter((e) => e.later?.when === next).length
  return (
    <div className={`${leadCard.replace('border-blue-600', 'border-emerald-600')} mt-4`}>
      <p className="text-xl font-bold leading-snug text-slate-900">{score.done === GOALS.length ? 'All five are done.' : 'Everything for today is done.'}</p>
      <p className="mt-1 text-sm text-slate-700"><span className="capitalize">{nextWord}</span> is set for {set} of {GOALS.length} goals. The night update fills in the rest.</p>
    </div>
  )
}

/**
 * Today's steps: one to do first, then the rest. `compact` (the Dashboard card) keeps the
 * same step on top and shortens everything under it.
 */
export default function NextSteps({ progress, compact = false }) {
  const { summary: { plan, score }, jump, actions } = progress
  const { lead, rest, ask, empty, moved, finished } = plan
  const top = useRef(null)
  const seen = useRef(jump)

  // Ticking a step in the list or putting one first changes the card at the top, so go there.
  // Only his own taps do this, never a refresh.
  useEffect(() => {
    if (seen.current === jump) return
    seen.current = jump
    top.current?.focus({ preventScroll: true })
    const box = top.current?.getBoundingClientRect()
    if (box && (box.top < 72 || box.top > window.innerHeight - 160)) top.current.scrollIntoView({ block: 'start' })
  }, [jump])

  const waiting = ask && lead ? [lead, ...rest] : rest
  const allEmpty = empty.length === GOALS.length
  return (
    <div>
      <div ref={top} tabIndex={-1} className="scroll-mt-20 outline-none">
        {ask ? <><Label>One quick thing</Label><AskCard key={ask.goal.key} progress={progress} entry={ask} /></>
          : lead ? <><Label>Do this first</Label><LeadCard key={lead.open.id} progress={progress} entry={lead} /></>
            : rest.length ? <p className="mt-4 text-sm text-slate-700">Nothing to start yet. {rest.length === 1 ? 'This step has' : 'These steps have'} a best time later today.</p>
              : score.done > 0 && !empty.length && <AllDone progress={progress} />}
      </div>

      {waiting.length > 0 && (
        <>
          <Label>{ask ? 'Still to do today' : lead ? 'Then' : 'Later today'}</Label>
          <ul className={list}>{waiting.map((e) => <StepRow key={e.open.id} progress={progress} entry={e} compact={compact} />)}</ul>
        </>
      )}
      {compact && empty.length > 0 && (
        <p className="mt-3 text-sm text-slate-500">{allEmpty ? 'Nothing set for today yet.' : `Needs a step: ${empty.map((e) => e.goal.label).join(', ')}.`} Pick on the progress page.</p>
      )}
      {!compact && empty.length > 0 && (
        <>
          <Label>{!allEmpty ? 'Needs a step' : empty.some((e) => e.suggested) ? 'Suggested for each goal' : 'Name one next step for each goal'}</Label>
          {allEmpty && <UseAll progress={progress} entries={empty} />}
          <ul className={`${list} ${allEmpty ? 'mt-2' : ''}`}>{empty.map((e) => <EmptyRow key={e.goal.key} progress={progress} entry={e} />)}</ul>
        </>
      )}
      {!compact && finished.length > 0 && (
        <>
          <Label>Done today</Label>
          <ul className={list}>{finished.map((e) => <DoneRow key={e.goal.key} progress={progress} entry={e} onPick={ask?.goal.key === e.goal.key ? null : actions.askNext} />)}</ul>
        </>
      )}
      {!compact && moved.length > 0 && (
        <>
          <Label>Set for a later day</Label>
          <ul className={list}>{moved.map((e) => <MovedRow key={e.goal.key} progress={progress} entry={e} />)}</ul>
        </>
      )}
    </div>
  )
}
