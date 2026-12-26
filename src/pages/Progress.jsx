import DailyWork from '../components/progress/DailyWork'
import DayGrid from '../components/progress/DayGrid'
import NextSteps from '../components/progress/NextSteps'
import Proof from '../components/progress/Proof'
import ScoreHeader from '../components/progress/ScoreHeader'
import SourceNote from '../components/progress/SourceNote'
import { useProgress } from '../hooks/useProgress'
import { PAGE_SOURCES } from '../lib/progress'
import { dayLabel } from '../lib/progressMath'

const card = 'mt-3 bg-white rounded-xl border border-slate-100 shadow-sm p-4'

const HIS_GOALS = [
  'The one number that means you are winning', 'Renter replies', 'Seller conversations', 'Applications', 'Houses rented, and by when', 'Cash in, and which businesses count',
]

const SOURCES_TEXT = [
  ['Houses rented and rent on lease', 'By itself, from lease dates. The unit status in the portal can be out of date, so it is not used.'],
  ['Rent received', 'By itself, from paid rent invoices. It starts when rent invoicing goes live.'],
  ['Happy Cuts', 'By itself, from paid projects and mows with a paid date.'],
  ['Stuff2Sold', 'By itself, your cut of each sale.'],
  ['Zillow replies and reply speed', 'Claude logs them from Zillow email. Replies typed in the Zillow app are not counted, so the real number can be higher.'],
  ['Texts, Messenger and calls you made', 'You tap them. If you and Claude log the same thing on the same day, the larger number counts, not both.'],
  ['Recorded calls', 'By itself. Each one counts for a goal only after you sort it.'],
  ['Tours', 'By itself, from tour dates in the tenant list.'],
  ['Numbers run', 'By itself, from the date on the listing.'],
  ['Applications', 'By itself, from the applied date.'],
  ['Offers, contracts, follow-ups, interviews, work items and ventures', 'You tap them.'],
]

function Section({ title, sub, children }) {
  return (
    <section>
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      {sub && <p className="text-sm text-slate-500">{sub}</p>}
      {children}
    </section>
  )
}

export default function Progress() {
  const progress = useProgress(PAGE_SOURCES)
  const { all, today, retry, movesWaiting } = progress
  const targets = all.targets?.data ?? []

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-10">
      <header className="space-y-3">
        <h1 className="font-semibold text-slate-500">{dayLabel(today, { weekday: 'long', month: 'long', day: 'numeric' })}</h1>
        <ScoreHeader progress={progress} />
      </header>

      <div className="grid grid-cols-1 items-start gap-8 md:grid-cols-2">
        <Section title="Your one next step for each goal" sub="Small enough to do now. Tick it, then name the next one.">
          <div className={card}>
            <SourceNote source={all.steps} onRetry={retry} />
            {all.steps?.data ? <NextSteps progress={progress} /> : all.steps?.status !== 'error' && <p className="text-sm text-slate-500">Loading…</p>}
          </div>
        </Section>

        <Section title="Days we moved each goal" sub="Last four weeks. Tap a day to see what counted.">
          <div className={card}>
            {movesWaiting ? <p className="text-sm text-slate-500">Loading…</p> : <DayGrid progress={progress} />}
          </div>
        </Section>
      </div>

      <Section title="The daily work that leads to results" sub="Each one is something you control, and it comes before the result. Bars are the last four weeks.">
        <DailyWork progress={progress} />
      </Section>

      <Section title="Proof it's working" sub="These move after the daily work does.">
        <Proof progress={progress} />
      </Section>

      <Section title="Goals only you can set" sub="The page shows no goal until you pick a number.">
        <div className={card}>
          <SourceNote source={all.targets} onRetry={retry} />
          {targets.length > 0 && (
            <ul className="mb-3 divide-y divide-slate-100 text-sm text-slate-900">
              {targets.map((t) => (
                <li key={t.id} className="py-2"><strong>{t.measure}</strong>: {t.target ?? 'no number yet'} {t.per && t.per !== 'by date' ? `per ${t.per}` : ''}{t.due ? ` by ${dayLabel(t.due)}` : ''}</li>
              ))}
            </ul>
          )}
          {all.targets?.data && targets.length === 0 && (
            <>
              <p className="text-sm text-slate-700">Nothing picked yet. These are yours to decide:</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-500">{HIS_GOALS.map((g) => <li key={g}>{g}</li>)}</ul>
            </>
          )}
        </div>
      </Section>

      <details className="bg-white rounded-xl border border-slate-100 shadow-sm px-4">
        <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold text-slate-900">Where each number comes from</summary>
        <dl className="space-y-3 pb-4 text-sm">
          {SOURCES_TEXT.map(([what, how]) => (
            <div key={what}><dt className="font-medium text-slate-900">{what}</dt><dd className="text-slate-500">{how}</dd></div>
          ))}
        </dl>
      </details>
    </div>
  )
}
