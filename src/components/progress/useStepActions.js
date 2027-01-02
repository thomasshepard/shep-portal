import { dayLabel, nextWorkday, shiftDate } from '../../lib/progressMath'
import { undoToast } from './undoToast'
import { useSave } from './useSave'

/** "tomorrow", or the day's name when it is further out. */
export const dayWord = (day, today) => (day === shiftDate(today, 1) ? 'tomorrow' : dayLabel(day, day < shiftDate(today, 7) ? { weekday: 'long' } : undefined))

/**
 * Every way to change a step, each saved in one write with an Undo. Taking, typing,
 * changing or moving a step writes its status, day and maker (thomas) together, so the
 * night update can tell it is his.
 */
export function useStepActions({ actions, today }) {
  const [busy, save] = useSave()
  const next = nextWorkday(today)

  /** Undo puts back exactly the fields this changed, and nothing else. */
  const change = (steps, fields, message, after) => save(async () => {
    const before = steps.map((s) => ({ id: s.id, change: Object.fromEntries(Object.keys(fields).map((k) => [k, s[k]])) }))
    await actions.changeSteps(steps.map((s) => ({ id: s.id, change: fields })))
    after?.()
    undoToast(message, () => actions.changeSteps(before))
  })
  const mine = (when) => ({ status: 'Open', when, createdBy: 'thomas' })

  return {
    busy,
    next,
    nextWord: dayWord(next, today),
    done: ({ goal, open, extraOpen, later }) => change([open], { status: 'Done', doneAt: new Date().toISOString() }, `${goal.label}: step done`,
      () => { if (!extraOpen.length && !later) actions.askNext(goal.key) }),
    reopen: (step) => change([step], { status: 'Open', doneAt: '' }, 'Step reopened'),
    drop: (step) => change([step], { status: 'Dropped' }, 'Step dropped'),
    moveTo: (step, day) => change([step], mine(day), day === today ? 'Back on today' : `Moved to ${dayWord(day, today)}`),
    reword: (step, text) => change([step], { text, ...mine(step.when || today) }, 'Step changed'),
    accept: (steps, day) => change(steps, mine(day), `${steps.length > 1 ? `${steps.length} steps set` : 'Set'} for ${day === today ? 'today' : dayWord(day, today)}`),
    add: (goal, text, day) => save(async () => {
      const saved = await actions.addStep({ goal: goal.key, text, when: day })
      undoToast(`Set for ${day === today ? 'today' : dayWord(day, today)}`, () => actions.changeSteps([{ id: saved.id, change: { status: 'Dropped' } }]))
    }),
  }
}
