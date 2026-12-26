import { useState } from 'react'
import { AUTO_SOURCE, answeredByWeek, channelSplit, dayLabel, shiftDate, sumBetween, weekStart, weeklyTotals } from '../../lib/progressMath'
import AddButton from './AddButton'
import CallSorter from './CallSorter'
import SourceNote from './SourceNote'
import WeekBars from './WeekBars'

const card = 'bg-white rounded-xl border border-slate-100 shadow-sm p-4'

// `add` is the word on the Add 1 button. No `add` means the number fills in by itself.
const GOAL_CARDS = [
  {
    key: 'rentals', title: 'Rentals', intro: 'Houses fill when renters hear back fast and get a tour.',
    measures: [
      { kind: 'answered', title: 'Renters answered within a day', how: 'Zillow only, as a share of renters who wrote. Calls, texts and Messenger have no reliable times.' },
      { kind: 'reply', title: 'Replies', add: 'reply', channels: true, how: 'Claude logs Zillow. Texts, Messenger and calls are the ones you logged. Count each person once a day per channel.' },
      { kind: 'tour', title: 'Tours', add: 'tour', how: 'By tour date, from your tenant list. Add one here only if it is not on that list.' },
    ],
  },
  {
    key: 'deals', title: 'Deals', intro: 'Every deal starts with a seller conversation, and there is no contract without an offer.',
    measures: [
      { kind: 'seller_conversation', title: 'Seller conversations', add: 'conversation', channels: true, how: 'You logged these, or Claude did from dated notes. Count each person once a day per channel.' },
      { kind: 'offer', title: 'Offers sent', add: 'offer', how: 'You tap it.' },
      { kind: 'numbers_run', title: 'Houses with numbers run', how: 'Fills in by itself. It gets an offer ready, so it never counts as one.' },
    ],
  },
  {
    key: 'jobs', title: 'Jobs', intro: 'More good applications should mean more interviews.',
    measures: [
      { kind: 'application', title: 'Applications sent', how: 'Fills in from your job table.', letters: true },
      { kind: 'application_followup', title: 'Follow-ups', add: 'follow-up', how: 'You tap it.' },
    ],
  },
  {
    key: 'sparta', title: 'Sparta flip', intro: 'The house can be listed once the work list is empty.',
    measures: [{ kind: 'work_item', title: 'Work list items finished', add: 'item', how: 'Tap it when one is done.' }],
  },
  {
    key: 'ventures', title: 'Ventures', intro: 'Each one only needs one step a week.',
    measures: [{ kind: 'venture_step', title: 'Venture steps', people: true, how: 'One tap each.' }],
  },
]

function Measure({ progress, goal, measure, date }) {
  const { summary: { counts, weeks }, all, today, retry } = progress
  const { kind, title, add, how } = measure
  const source = all[AUTO_SOURCE[kind] ?? 'log']
  const people = measure.people ? all.partners?.data : null

  let headline = <p className="text-sm text-slate-500">Loading…</p>
  let bars = null
  if (!source?.data) {
    if (source?.status === 'error') headline = null
  } else if (kind === 'answered') {
    const byWeek = answeredByWeek(counts, weeks)
    const now = byWeek[3]
    if (byWeek.some(Boolean)) bars = <WeekBars weeks={weeks} values={byWeek.map((w) => w && w.percent)} suffix="%" />
    headline = now
      ? <BigNumber value={now.answered} note={`of ${now.wrote} this week`} />
      : <p className="text-slate-500">No record yet this week</p>
  } else {
    const everLogged = AUTO_SOURCE[kind] ? true : all.log.data.some((r) => r.goal === goal.key && r.kind === kind)
    const week = sumBetween(counts, goal.key, kind, weekStart(today), today)
    if (!everLogged && !week.total) headline = <p className="text-slate-500">No record yet</p>
    else {
      const split = channelSplit(week.channels)
      const note = measure.people && people ? `of ${people.length} moved this week` : 'this week'
      headline = <BigNumber value={measure.people ? week.who.size : week.total} note={note} split={split} />
      if (!measure.people) bars = <WeekBars weeks={weeks} values={weeklyTotals(counts, goal.key, kind, weeks)} />
    }
  }

  return (
    <div className="space-y-2 border-t border-slate-100 pt-3">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-slate-900">{title}</h4>
          {headline}
        </div>
        {bars}
      </div>
      <SourceNote source={source} onRetry={retry} />
      {measure.letters && all.letters?.data != null && <p className="text-sm text-slate-700">{all.letters.data} letter{all.letters.data === 1 ? ' is' : 's are'} ready to send.</p>}
      <p className="text-sm text-slate-500">{how}</p>
      {add && <AddButton progress={progress} date={date} goal={goal.key} kind={kind} label={add} channels={measure.channels} />}
      {measure.people && (people
        ? <AddButton progress={progress} date={date} goal={goal.key} kind={kind} people={people} />
        : <SourceNote source={all.partners} onRetry={retry} />)}
    </div>
  )
}

function BigNumber({ value, note, split }) {
  return (
    <>
      <p className="text-3xl font-bold leading-tight tabular-nums text-slate-900">{value} <span className="text-sm font-normal text-slate-500">{note}</span></p>
      {split && <p className="text-sm text-slate-500">{split}</p>}
    </>
  )
}

/** The daily work that leads to results: one card per goal, plus the recorded calls to sort. */
export default function DailyWork({ progress }) {
  const { today } = progress
  const [yesterday, setYesterday] = useState(false)
  const date = yesterday ? shiftDate(today, -1) : today
  const choice = (on) => `min-h-[44px] flex-1 rounded-md px-3 text-sm font-medium ${on ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`

  return (
    <>
      <div className="mt-3 flex max-w-sm rounded-lg bg-slate-200 p-1" role="group" aria-label="Which day your taps count for">
        <button type="button" aria-pressed={!yesterday} className={choice(!yesterday)} onClick={() => setYesterday(false)}>Log for today</button>
        <button type="button" aria-pressed={yesterday} className={choice(yesterday)} onClick={() => setYesterday(true)}>For yesterday</button>
      </div>
      {yesterday && <p className="mt-2 text-sm text-slate-700">Your taps count for {dayLabel(date)}.</p>}
      <div className="mt-3 grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        {GOAL_CARDS.map((goal) => (
          <div key={goal.key} className={`${card} space-y-3`}>
            <div>
              <h3 className="font-semibold text-slate-900">{goal.title}</h3>
              <p className="text-sm text-slate-500">{goal.intro}</p>
            </div>
            {goal.measures.map((m) => <Measure key={m.kind} progress={progress} goal={goal} measure={m} date={date} />)}
          </div>
        ))}
        <div className={card}><CallSorter progress={progress} /></div>
      </div>
    </>
  )
}
