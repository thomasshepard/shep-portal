import { Home } from 'lucide-react'
import { HOUSE_IDS } from '../../lib/progress'
import { dayLabel, housesRented, monthTotal, sumBetween } from '../../lib/progressMath'
import AddButton from './AddButton'
import SourceNote from './SourceNote'

const card = 'bg-white rounded-xl border border-slate-100 shadow-sm p-4 space-y-3'
const money = (n, cents = false) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })
const Loading = () => <p className="text-sm text-slate-500">Loading…</p>
const Big = ({ children, note }) => (
  <p className="flex flex-wrap items-baseline gap-x-2">
    <span className="whitespace-nowrap text-4xl font-bold tracking-tight text-slate-900">{children}</span>{' '}
    <span className="text-sm text-slate-500">{note}</span>
  </p>
)

function Houses({ progress }) {
  const { all, today, retry } = progress
  if (!all.leases?.data) return all.leases?.status === 'error' ? <SourceNote source={all.leases} onRetry={retry} /> : <Loading />
  const { rentedIds, emptyIds, monthlyRent } = housesRented(all.leases.data, HOUSE_IDS, today)
  const houses = all.houses?.data ?? []
  const empty = houses.filter((h) => emptyIds.includes(h.id))
  const asking = empty.reduce((n, h) => n + h.asking, 0)
  const unpriced = empty.filter((h) => !h.asking).length
  return (
    <>
      <Big note="rented today">{rentedIds.length} of {HOUSE_IDS.length}</Big>
      <div className="flex gap-2" role="img" aria-label={`${rentedIds.length} rented, ${emptyIds.length} empty`}>
        {HOUSE_IDS.map((id, i) => {
          const on = i < rentedIds.length
          return <Home key={id} size={28} strokeWidth={2} className={on ? 'text-blue-500' : 'text-slate-400'} fill={on ? 'currentColor' : 'none'} strokeDasharray={on ? undefined : '3 3'} />
        })}
      </div>
      <p className="text-sm text-slate-500">
        {money(monthlyRent)} a month is on lease.
        {asking > 0 && ` The empty ones would add ${money(asking)} a month at today's asking rents.`}
        {unpriced > 0 && ` ${unpriced} empty house${unpriced === 1 ? ' has' : 's have'} no asking rent saved.`}
      </p>
      {empty.length > 0 && <p className="text-sm text-slate-500">Empty: {empty.map((h) => h.name).join(', ')}.</p>}
      <SourceNote source={all.leases} onRetry={retry} />
      <SourceNote source={all.houses} onRetry={retry} />
    </>
  )
}

function Cash({ progress }) {
  const { all, today, retry } = progress
  const month = today.slice(0, 7)
  const last = new Date(`${month}-01T12:00:00Z`)
  last.setUTCMonth(last.getUTCMonth() - 1)
  const lastMonth = last.toISOString().slice(0, 7)
  const monthName = (m) => dayLabel(`${m}-01`, { month: 'long' })

  // Rent has no paid invoices yet, so it isn't connected. That is not the same as $0.
  const rows = [
    { key: 'rent', label: 'Rent', source: all.rent, notConnected: all.rent?.data && !all.rent.data.length },
    { key: 'happyCuts', label: 'Happy Cuts', source: all.happyCuts },
    { key: 'stuff2sold', label: 'Stuff2Sold, your cut', source: all.stuff2sold },
  ]
  const counted = rows.filter((r) => r.source?.data && !r.notConnected)
  const total = counted.reduce((n, r) => n + monthTotal(r.source.data, month), 0)
  const left = rows.filter((r) => !counted.includes(r))

  return (
    <>
      {counted.length ? <Big note={`so far in ${monthName(month)}`}>{money(total)}</Big> : <Loading />}
      {counted.length > 0 && left.length > 0 && <p className="text-sm text-amber-700">Not in this total: {left.map((r) => r.label).join(', ')}.</p>}
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="py-1 font-normal"><span className="sr-only">Business</span></th>
            <th className="py-1 pl-3 text-right font-normal">{monthName(lastMonth)}</th>
            <th className="py-1 pl-3 text-right font-normal">{monthName(month)}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-slate-100 text-slate-900">
              <td className="py-2 pr-2">{r.label}</td>
              {!r.source?.data || r.notConnected ? (
                <td colSpan={2} className="py-2 text-right text-slate-500">
                  {r.notConnected ? 'Not connected yet' : r.source?.status === 'error' ? "Couldn't read" : 'Loading…'}
                </td>
              ) : (
                <>
                  <td className="py-2 pl-3 text-right tabular-nums">{money(monthTotal(r.source.data, lastMonth), true)}</td>
                  <td className="py-2 pl-3 text-right tabular-nums">{money(monthTotal(r.source.data, month), true)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.map((r) => <SourceNote key={r.key} source={r.source} onRetry={retry} />)}
      <p className="text-sm text-slate-500">Security deposits are left out. Happy Cuts goes by job date, since projects have no paid date.</p>
    </>
  )
}

/** Results. They move after the daily work does, and never count toward the streak. */
export default function Proof({ progress }) {
  const { all, summary: { counts }, today, retry } = progress
  const log = all.log?.data
  const start = log?.length ? log.reduce((d, r) => (r.date && r.date < d ? r.date : d), today) : today
  const total = (goal, kind) => sumBetween(counts, goal, kind, start, today).total
  const week = sumBetween(counts, 'ventures', 'venture_step', progress.summary.weeks[3], today)
  const sinceStart = `since ${dayLabel(start, { month: 'short', day: 'numeric' })}`
  const logged = (fn) => (log ? fn() : all.log?.status === 'error' ? null : <Loading />)

  return (
    <div className="mt-3 grid grid-cols-1 items-start gap-4 md:grid-cols-2">
      <div className={card}><h3 className="font-semibold text-slate-900">Houses rented</h3><Houses progress={progress} /></div>
      <div className={card}><h3 className="font-semibold text-slate-900">Cash in</h3><Cash progress={progress} /></div>

      <div className={card}>
        <h3 className="font-semibold text-slate-900">Deals moving forward</h3>
        {logged(() => {
          const contracts = total('deals', 'contract')
          const offers = total('deals', 'offer')
          return (
            <>
              <Big note={`under contract ${sinceStart}`}>{contracts || 'None'}</Big>
              <p className="text-sm text-slate-500">
                {offers ? `${offers} offer${offers === 1 ? '' : 's'} sent` : 'No offers on record'}, {total('deals', 'seller_conversation')} seller conversations
                {all.runs?.data ? `, ${total('deals', 'numbers_run')} houses with numbers run` : ''}.
              </p>
            </>
          )
        })}
        <SourceNote source={all.log} onRetry={retry} />
        <AddButton progress={progress} date={today} goal="deals" kind="contract" label="contract" />
      </div>

      <div className={card}>
        <h3 className="font-semibold text-slate-900">Job interviews</h3>
        {logged(() => <Big note={all.applications?.data ? `from ${total('jobs', 'application')} applications ${sinceStart}` : sinceStart}>{total('jobs', 'interview') || 'None'}</Big>)}
        <SourceNote source={all.log} onRetry={retry} />
        <AddButton progress={progress} date={today} goal="jobs" kind="interview" label="interview" />
      </div>

      <div className={card}>
        <h3 className="font-semibold text-slate-900">Sparta flip</h3>
        {logged(() => {
          const items = total('sparta', 'work_item')
          return items ? <Big note={`work list items finished ${sinceStart}`}>{items}</Big> : <p className="text-slate-500">No record yet. It counts the work list items you tap above.</p>
        })}
        <SourceNote source={all.log} onRetry={retry} />
      </div>

      <div className={card}>
        <h3 className="font-semibold text-slate-900">Ventures</h3>
        {logged(() => <Big note="moved this week">{week.who.size}{all.partners?.data ? ` of ${all.partners.data.length}` : ''}</Big>)}
        {week.who.size > 0 && <p className="text-sm text-slate-500">{[...week.who].join(', ')}</p>}
        <SourceNote source={all.log} onRetry={retry} />
      </div>
    </div>
  )
}
