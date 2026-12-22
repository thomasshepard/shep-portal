import { useEffect, useState, useCallback } from 'react'
import toast from 'react-hot-toast'
import { syncNudges, approveNudge, skipNudge, listOptOuts, setOptOut, listLeaseTenants } from '../lib/rentNudges'
import { fmtCurrency, fmtDate } from '../lib/airtable'

const STAGE = {
  friendly: { label: 'Day 3 reminder', chip: 'bg-amber-100 text-amber-800' },
  firm: { label: 'Day 5 late fee notice', chip: 'bg-red-100 text-red-700' },
}

function NudgeCard({ n, onChanged }) {
  const [text, setText] = useState(n.edited_body ?? n.body)
  const [busy, setBusy] = useState(false)
  const approved = n.status === 'approved'
  const final = n.edited_body ?? n.body

  const run = async fn => {
    setBusy(true)
    try { await fn(); onChanged() } catch (e) { toast.error(e.message) } finally { setBusy(false) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(final); toast.success('Copied') } catch { toast.error('Could not copy') }
  }
  const mailto = `mailto:${n.email || ''}?subject=${encodeURIComponent(n.subject || '')}&body=${encodeURIComponent(final)}`

  return (
    <div className="border border-gray-100 rounded-lg p-4 space-y-3">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <span className="font-medium text-gray-900">{n.address || 'Unknown property'}</span>
        <span className="text-gray-500">{n.tenant_name}</span>
        <span className={`px-2 py-0.5 rounded-full text-xs ${STAGE[n.stage].chip}`}>{STAGE[n.stage].label}</span>
        <span className="text-xs text-gray-400">{fmtCurrency(n.amount_cents / 100)} due {fmtDate(n.due_date)}</span>
        {approved && <span className="px-2 py-0.5 rounded-full text-xs bg-green-100 text-green-700">Approved</span>}
      </div>

      {(n.warnings || []).map((w, i) => <p key={i} className="text-xs text-amber-700">{w}</p>)}

      {approved ? (
        <p className="text-sm text-gray-800 bg-gray-50 rounded-lg p-3 whitespace-pre-wrap">{final}</p>
      ) : (
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          rows={4}
          className="w-full text-sm border border-gray-300 rounded-lg p-2"
        />
      )}

      <div className="flex gap-2 flex-wrap items-center">
        {!approved && (
          <>
            <button disabled={busy || !text.trim()} onClick={() => run(() => approveNudge(n.id, text !== n.body ? text : null))}
              className="bg-blue-600 text-white px-3 py-1.5 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50">
              Approve
            </button>
            <button disabled={busy} onClick={() => run(() => skipNudge(n.id))}
              className="bg-gray-100 text-gray-700 px-3 py-1.5 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50">
              Skip
            </button>
            <span className="text-xs text-gray-400">Nothing is sent. Approving unlocks the email draft.</span>
          </>
        )}
        {approved && (
          <>
            {n.email && (
              <a href={mailto} className="bg-blue-600 text-white px-3 py-1.5 rounded-lg text-sm font-medium hover:bg-blue-700">
                Open email draft ({n.email})
              </a>
            )}
            <button onClick={copy} className="bg-gray-100 text-gray-700 px-3 py-1.5 rounded-lg text-sm font-medium hover:bg-gray-200">Copy</button>
            {n.phone && (
              <a href={`sms:${n.phone}?&body=${encodeURIComponent(final)}`} className="text-sm text-blue-600 hover:underline">
                Optional text ({n.phone})
              </a>
            )}
            <span className="text-xs text-gray-400">You send it yourself; nothing goes out from here.</span>
          </>
        )}
      </div>
    </div>
  )
}

function ReminderSwitches({ onChanged }) {
  const [tenants, setTenants] = useState([])
  const [off, setOff] = useState(new Set())
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let live = true
    Promise.all([listLeaseTenants(), listOptOuts()])
      .then(([t, o]) => { if (live) { setTenants(t); setOff(new Set(o.map(x => x.tenant_id))) } })
      .catch(e => { if (live) toast.error(e.message) })
    return () => { live = false }
  }, [tick])

  const toggle = async t => {
    try {
      await setOptOut(t.id, t.name, !off.has(t.id))
      setTick(x => x + 1)
      onChanged()
    } catch (e) { toast.error(e.message) }
  }

  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer text-gray-500">Late reminders by tenant ({off.size} off)</summary>
      <p className="text-xs text-gray-400 my-2">Turn off for tenants who pay by check, for example the Patels.</p>
      <div className="grid sm:grid-cols-2 gap-1">
        {tenants.map(t => (
          <label key={t.id} className="flex items-center gap-2 text-gray-700">
            <input type="checkbox" checked={!off.has(t.id)} onChange={() => toggle(t)} />
            {t.name} {off.has(t.id) && <span className="text-xs text-gray-400">(off)</span>}
          </label>
        ))}
      </div>
    </details>
  )
}

export default function RentNudgesPanel() {
  const [nudges, setNudges] = useState(null)
  const [error, setError] = useState(null)

  const [tick, setTick] = useState(0)
  const load = useCallback(() => setTick(t => t + 1), [])

  useEffect(() => {
    let live = true
    syncNudges()
      .then(r => { if (live) { setNudges(r); setError(null) } })
      .catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [tick])

  if (error) return <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">Late rent reminders: {error}</p>
  if (!nudges) return null

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-1">
        Late rent reminders <span className="text-gray-400 font-normal normal-case">({nudges.filter(n => n.status === 'pending').length} waiting for you)</span>
      </h2>
      <p className="text-xs text-gray-400 mb-4">Email drafts only. They stop on their own once the invoice is paid or a bank payment has started.</p>
      <div className="space-y-3">
        {nudges.map(n => <NudgeCard key={n.id} n={n} onChanged={load} />)}
      </div>
      <ReminderSwitches onChanged={load} />
    </div>
  )
}
