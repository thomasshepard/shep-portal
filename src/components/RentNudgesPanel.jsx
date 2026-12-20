import { useEffect, useState, useCallback } from 'react'
import toast from 'react-hot-toast'
import { syncNudges, approveNudge, skipNudge } from '../lib/rentNudges'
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
            <span className="text-xs text-gray-400">Nothing is sent. Approving unlocks copy.</span>
          </>
        )}
        {approved && (
          <>
            <button onClick={copy} className="bg-blue-600 text-white px-3 py-1.5 rounded-lg text-sm font-medium hover:bg-blue-700">Copy text</button>
            {n.phone && (
              <a href={`sms:${n.phone}?&body=${encodeURIComponent(final)}`} className="text-sm text-blue-600 hover:underline">
                Open in Messages ({n.phone})
              </a>
            )}
            <span className="text-xs text-gray-400">You send it yourself from your phone.</span>
          </>
        )}
      </div>
    </div>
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

  if (error) return <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">Late rent texts: {error}</p>
  if (!nudges?.length) return null

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-1">
        Late rent texts <span className="text-gray-400 font-normal normal-case">({nudges.filter(n => n.status === 'pending').length} waiting for you)</span>
      </h2>
      <p className="text-xs text-gray-400 mb-4">Drafts only. They stop on their own once the invoice is paid or a bank payment has started.</p>
      <div className="space-y-3">
        {nudges.map(n => <NudgeCard key={n.id} n={n} onChanged={load} />)}
      </div>
    </div>
  )
}
