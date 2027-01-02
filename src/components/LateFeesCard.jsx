import { useState } from 'react'
import toast from 'react-hot-toast'
import { checkLateRent, sendLateFee, showDates, skipLateFee } from '../lib/rentInvoices'
import { fmtCurrency, fmtDate } from '../lib/airtable'

// Drafted late fees. A draft is only a row in Airtable: the tenant hears nothing
// until Send is tapped and confirmed. Skip is final for that rent invoice.
export default function LateFeesCard({ fees, notes = [], waiting = 0, onChange }) {
  const [confirming, setConfirming] = useState(null) // { runKey, act: 'send' | 'skip' }
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState({})

  const run = async work => {
    setBusy(true)
    try {
      await work()
    } catch (e) {
      toast.error(e.message)
    } finally {
      setConfirming(null)
      setBusy(false)
      onChange()
    }
  }

  const handleCheck = () => run(async () => {
    const r = await checkLateRent()
    if (r.errors.length) toast.error(`${r.errors.length} could not be updated: ${r.errors[0].error}`)
    else toast.success(`${r.markedPastDue} marked Past Due, ${r.feesDrafted} late fees drafted`)
  })

  const handleConfirm = fee => run(async () => {
    const send = confirming.act === 'send'
    const r = send ? await sendLateFee(fee.runKey, fee.cents) : await skipLateFee(fee.runKey)
    setErrors(prev => ({ ...prev, [fee.runKey]: r.warning || (r.ok ? null : r.error) }))
    if (r.warning) toast.error(r.warning)
    else if (r.ok) toast.success(send ? 'Late fee sent' : 'Late fee skipped')
    else toast.error(send ? 'Not sent' : 'Not skipped')
  })

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      <div className="flex items-center justify-between mb-1 gap-3">
        <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide">
          Late fees {fees.length > 0 && <span className="text-gray-400 font-normal normal-case">({fees.length})</span>}
        </h2>
        <button
          onClick={handleCheck}
          disabled={busy}
          className="text-sm text-gray-500 hover:text-gray-800 border border-gray-300 rounded-lg px-3 py-1.5 disabled:opacity-50"
        >
          Check for late rent{waiting > 0 ? ` (${waiting})` : ''}
        </button>
      </div>
      <p className="text-xs text-gray-400 mb-4">
        Drafts only. The tenant gets nothing until you tap Send. If the last grace day was a holiday, wait a day first.
      </p>

      {fees.length === 0 && <p className="text-gray-500 text-sm py-4 text-center">No late fees waiting.</p>}

      <div className="space-y-3">
        {fees.map(fee => {
          const act = confirming?.runKey === fee.runKey ? confirming.act : null
          const error = errors[fee.runKey] || fee.lastError
          return (
            <div key={fee.runKey} className="p-4 border border-gray-100 rounded-lg space-y-2">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium text-gray-900">{fmtCurrency(fee.amount)} · {fee.address || 'No property'}</p>
                  <p className="text-sm text-gray-500">{fee.payerName || 'No payer'} · {fee.accountName || 'No account'}</p>
                  <p className="text-sm text-gray-500">
                    Rent due {fmtDate(fee.rentDueDate)}
                    {fee.graceEnd && `, grace ended ${fmtDate(fee.graceEnd)}`}
                    {!fee.blocked && `, ${fmtCurrency(fee.unpaid)} unpaid`}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setConfirming({ runKey: fee.runKey, act: 'send' })}
                    disabled={busy || !!fee.blocked}
                    className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Send
                  </button>
                  <button
                    onClick={() => setConfirming({ runKey: fee.runKey, act: 'skip' })}
                    disabled={busy}
                    className="bg-gray-100 text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50"
                  >
                    Skip
                  </button>
                </div>
              </div>
              {fee.blocked && <p className="text-sm text-amber-700">{showDates(fee.blocked)}</p>}
              {error && <p className="text-sm text-red-700">{showDates(error)}</p>}
              {act && (
                <div className="border-2 border-yellow-300 bg-yellow-50 rounded-lg p-4 space-y-3">
                  <p className="text-sm text-gray-800">
                    {act === 'send'
                      ? `Send a ${fmtCurrency(fee.amount)} late fee to ${fee.payerName} through ${fee.accountName}? Stripe emails them a pay link.`
                      : 'Skip this late fee for good? This rent invoice will never get another one.'}
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleConfirm(fee)}
                      disabled={busy}
                      className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
                    >
                      {busy ? 'Working…' : act === 'send' ? 'Send now' : 'Skip it'}
                    </button>
                    <button
                      onClick={() => setConfirming(null)}
                      disabled={busy}
                      className="bg-gray-100 text-gray-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-gray-200 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {notes.length > 0 && (
        <div className="mt-4 bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-1">
          {notes.map(n => (
            <p key={n.rentKey} className="text-sm text-amber-800">
              {n.address || 'No property'}, rent due {fmtDate(n.dueDate)}: {showDates(n.text)}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}
