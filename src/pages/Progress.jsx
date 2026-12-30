import CallSorter from '../components/progress/CallSorter'
import DailyWork from '../components/progress/DailyWork'
import DayGrid from '../components/progress/DayGrid'
import DueToday from '../components/progress/DueToday'
import LogRow from '../components/progress/LogRow'
import NextSteps from '../components/progress/NextSteps'
import Proof from '../components/progress/Proof'
import ScoreHeader from '../components/progress/ScoreHeader'
import SourceNote from '../components/progress/SourceNote'
import Streak from '../components/progress/Streak'
import ThisWeek from '../components/progress/ThisWeek'
import { useProgress } from '../hooks/useProgress'
import { PAGE_SOURCES } from '../lib/progress'
import { dayLabel } from '../lib/progressMath'

const card = 'rounded-xl border border-slate-100 bg-white shadow-sm'

const SOURCES_TEXT = [
  ['Next steps', 'From your next steps list. A finished step counts for its goal on the day you ticked it, on its own line, so a reply is never counted twice.'],
  ['Tasks due today', 'From your Tasks page: unfinished and due today.'],
  ['Houses rented and rent on lease', 'By itself, from lease dates. The unit status in the portal can be out of date, so it is not used.'],
  ['Rent received', 'By itself, from paid rent invoices. It starts when rent invoicing goes live.'],
  ['Happy Cuts', 'By itself, from paid projects and mows with a paid date.'],
  ['Stuff2Sold', 'By itself, your cut of each sale.'],
  ['Zillow replies and reply speed', 'Claude logs them from Zillow email. Replies typed in the Zillow app are not counted, so the real number can be higher.'],
  ['Texts, Messenger and calls you made', 'You tap them. If you and Claude log the same thing on the same day, the larger number counts, not both.'],
  ['Recorded calls', 'By itself. Each one counts for a goal only after you sort it.'],
  ['Showings', 'By itself, from the tenant list, once the showing time has passed.'],
  ['Numbers run', 'By itself, from the date on the listing.'],
  ['Applications', 'By itself, from the applied date.'],
  ['Offers, contracts, follow ups, interviews, work items and ventures', 'You tap them.'],
]

function Section({ title, children }) {
  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-slate-500">{title}</h2>
      {children}
    </section>
  )
}

function Fold({ title, children }) {
  return (
    <details className={`${card} px-4`}>
      <summary className="flex min-h-[48px] cursor-pointer items-center font-semibold text-slate-900">{title}</summary>
      <div className="space-y-6 pb-4">{children}</div>
    </details>
  )
}

export default function Progress() {
  const progress = useProgress(PAGE_SOURCES)
  const { all, today, retry, movesWaiting } = progress

  return (
    <div className="mx-auto max-w-5xl pb-10">
      <div className="grid grid-cols-1 items-start gap-x-8 gap-y-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          <h1 className="mb-2 font-semibold text-slate-500">{dayLabel(today, { weekday: 'long', month: 'long', day: 'numeric' })}</h1>
          <ScoreHeader progress={progress} />
          <SourceNote source={all.steps} onRetry={retry} />
          <div className="mt-4"><DueToday progress={progress} /></div>
          {all.steps?.data && <NextSteps progress={progress} />}
        </div>

        <div className="space-y-6">
          <Section title="This week"><div className={card}><ThisWeek progress={progress} /></div></Section>
          <Section title="Log something else you did"><LogRow progress={progress} /></Section>
        </div>
      </div>

      <div className="mt-8 space-y-3">
        <Fold title="Last four weeks">
          <Streak progress={progress} />
          {movesWaiting ? <p className="text-sm text-slate-500">Loading…</p> : <DayGrid progress={progress} />}
          <DailyWork progress={progress} />
        </Fold>
        <Fold title="Recorded calls"><CallSorter progress={progress} /></Fold>
        <Fold title="Results"><Proof progress={progress} /></Fold>
        <Fold title="Where each number comes from">
          <dl className="space-y-3 text-sm">
            {SOURCES_TEXT.map(([what, how]) => (
              <div key={what}><dt className="font-medium text-slate-900">{what}</dt><dd className="text-slate-500">{how}</dd></div>
            ))}
          </dl>
        </Fold>
      </div>
    </div>
  )
}
