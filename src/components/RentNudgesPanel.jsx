import { useEffect, useState, useCallback } from 'react'
import toast from 'react-hot-toast'
import { syncNudges, approveNudge, skipNudge, markNudgeSent, takeNudge, setReminders, NOT_SET_UP } from '../lib/rentNudges'
import { centralToday } from '../lib/rentInvoices'
import { fmtCurrency, fmtDate } from '../lib/airtable'

const STAGE = {
  friendly: { label: 'Day 3 reminder', chip: 'bg-amber-100 text-amber-800' },
  firm: { label: 'Day 5 notice', chip: 'bg-red-100 text-red-700' },
}
const PRIMARY = 'bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50'
const PLAIN = 'bg-gray-100 text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50'

function NudgeCard({ n, onChanged }) {
  const [text, setText] = useState(n.edited_body ?? n.body)
  const [busy, setBusy] = useState(false)
  const approved = n.status === 'approved'
  const final = n.edited_body ?? n.body

  const run = async work => {
    setBusy(true)
    try {
      await work()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
      onChanged()
    }
  }
  const open = link => run(async () => { await takeNudge(n); window.location.href = link })
  const copy = () => run(async () => {
    // Safari only lets a copy start on the tap itself, so it gets the text as a promise.
    const text = takeNudge(n).then(() => new Blob([final], { type: 'text/plain' }))
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]) } catch {
      await text
      throw new Error('Could not copy. Select the text above instead.')
    }
    toast.success('Copied')
  })

  return (
    <div className="p-4 border border-gray-100 rounded-lg space-y-3">
      <div className="space-y-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium text-gray-900">{n.address || 'No property'}</span>
          <span className={`px-2 py-0.5 rounded-full text-xs ${STAGE[n.stage].chip}`}>{STAGE[n.stage].label}</span>
          {approved && <span className="px-2 py-0.5 rounded-full text-xs bg-green-100 text-green-700">Approved</span>}
        </div>
        <p className="text-sm text-gray-500">
          {n.tenant_name || 'No tenant'} · {fmtCurrency(n.unpaid_cents / 100)} unpaid, due {fmtDate(n.due_date)}
        </p>
      </div>

      {(n.warnings || []).map(w => <p key={w} className="text-sm text-amber-700">{w}.</p>)}

      {approved ? (
        <p className="text-sm text-gray-800 bg-gray-50 rounded-lg p-3 whitespace-pre-wrap">{final}</p>
      ) : (
        <textarea
          aria-label="Reminder text"
          value={text}
          onChange={e => setText(e.target.value)}
          rows={6}
          className="w-full text-sm bg-white text-gray-900 border border-gray-300 rounded-lg p-3"
        />
      )}

      {!approved && (
        <div className="flex gap-2 flex-wrap">
          <button disabled={busy || !text.trim()} onClick={() => run(() => approveNudge(n, text))} className={PRIMARY}>Approve</button>
          <button disabled={busy} onClick={() => run(() => skipNudge(n))} className={PLAIN}>Skip</button>
        </div>
      )}
      {approved && (
        <>
          {n.opened_at && (
            <p className="text-sm text-amber-700">
              You opened or copied this on {fmtDate(centralToday(new Date(n.opened_at)))}. If it went out, tap I sent it so it isn&apos;t sent twice.
            </p>
          )}
          <div className="flex gap-2 flex-wrap">
            {n.opened_at && <button disabled={busy} onClick={() => run(() => markNudgeSent(n))} className={PRIMARY}>I sent it</button>}
            {n.email && (
              <button
                disabled={busy}
                onClick={() => open(`mailto:${n.email}?subject=${encodeURIComponent(n.subject)}&body=${encodeURIComponent(final)}`)}
                className={n.opened_at ? PLAIN : PRIMARY}
              >
                {n.opened_at ? 'Open again' : 'Open email'}
              </button>
            )}
            <button disabled={busy} onClick={copy} className={PLAIN}>Copy text</button>
            {n.phone && <button disabled={busy} onClick={() => open(`sms:${n.phone}?&body=${encodeURIComponent(final)}`)} className={PLAIN}>Text instead</button>}
            <button disabled={busy} onClick={() => run(() => skipNudge(n))} className={PLAIN}>Skip</button>
          </div>
        </>
      )}
    </div>
  )
}

function ReminderSwitches({ tenants, onChanged }) {
  const [busy, setBusy] = useState(false)
  const toggle = async t => {
    setBusy(true)
    try {
      await setReminders(t, !t.on)
    } catch (e) {
      toast.error(e.message)
    } finally {
      setBusy(false)
      onChanged()
    }
  }
  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer text-gray-500">Reminders by tenant ({tenants.filter(t => !t.on).length} off)</summary>
      <p className="text-xs text-gray-400 my-2">Untick anyone who pays by check. They get no reminders until you tick them again.</p>
      <div className="grid sm:grid-cols-2 gap-x-4">
        {tenants.map(t => (
          <label key={t.id} className="flex items-center gap-2 py-1.5 text-gray-700">
            <input type="checkbox" checked={t.on} disabled={busy} onChange={() => toggle(t)} className="w-4 h-4" />
            {t.name} {!t.on && <span className="text-xs text-gray-400">(off)</span>}
          </label>
        ))}
      </div>
    </details>
  )
}

export default function RentNudgesPanel() {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tick, setTick] = useState(0)
  const load = useCallback(() => setTick(t => t + 1), [])

  useEffect(() => {
    let live = true
    syncNudges()
      .then(d => { if (live) { setData(d); setError(null) } })
      .catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [tick])

  // Rent may have been paid while this page sat open.
  useEffect(() => {
    const back = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [load])

  if (!data && !error) return null
  const nudges = data?.nudges || []

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-1">
        Late rent reminders {nudges.length > 0 && <span className="text-gray-400 font-normal normal-case">({nudges.length})</span>}
      </h2>
      {error === NOT_SET_UP ? (
        <p className="text-sm text-gray-500">Not set up yet. Run the rent_nudges SQL file in Supabase first.</p>
      ) : (
        <>
          <p className="text-xs text-gray-400 mb-4">
            Drafts only. You send them yourself. If a tenant paid by check, mark the invoice paid in Stripe first. If the last grace day was a holiday, wait a day before a notice that names a late fee.
          </p>
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4 flex items-center justify-between gap-3">
              <p className="text-sm text-red-700">Could not check the rent: {error}</p>
              <button onClick={load} className="text-sm text-red-700 hover:underline flex-shrink-0">Try again</button>
            </div>
          )}
          {data && nudges.length === 0 && <p className="text-gray-500 text-sm py-4 text-center">No reminders waiting.</p>}
          {/* Off after a failed check, but still there so a half-typed edit isn't lost */}
          <fieldset disabled={!!error} className={`space-y-3 min-w-0 ${error ? 'opacity-50' : ''}`}>
            {nudges.map(n => <NudgeCard key={n.id + n.status + n.body} n={n} onChanged={load} />)}
          </fieldset>
          {data && <ReminderSwitches tenants={data.tenants} onChanged={load} />}
        </>
      )}
    </div>
  )
}
