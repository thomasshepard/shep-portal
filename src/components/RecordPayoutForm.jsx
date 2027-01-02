import { useState } from 'react'
import { ITEM, PAYOUT_METHODS, num, money, shortDate, itemTitle } from '../lib/stuff2soldBase'
import { payoutTotal, validatePayout } from '../lib/stuff2soldPayout'
import { localToday } from '../lib/stuff2soldSale'

// text-base on phones: iOS zooms the page when a field's text is under 16px.
const FIELD = 'mt-1 block w-full min-w-0 h-11 px-2.5 rounded-lg border border-slate-300 text-base sm:text-sm bg-white text-slate-900'

/** Records a payment he already made. `onSave(plan)` does the saving and resolves when it's over. */
export default function RecordPayoutForm({ name, method: savedMethod, items, onSave, onCancel }) {
  const payable = items.filter(i => num(i.fields[ITEM.OWNER_PAYOUT]) != null)
  const [ticked, setTicked] = useState(() => new Set(payable.map(i => i.id)))
  const [typed, setTyped] = useState(null) // null: the amount follows the ticked total
  const [date, setDate] = useState(() => localToday())
  const [method, setMethod] = useState(PAYOUT_METHODS.includes(savedMethod) ? savedMethod : '')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const picked = payable.filter(i => ticked.has(i.id))
  const total = payoutTotal(picked)
  const amount = typed ?? total.toFixed(2)
  const check = validatePayout({ items: picked, amount, date, method, note })

  function toggle(id) {
    setTicked(s => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })
    setTyped(null)
    setError('')
  }

  async function save(e) {
    e.preventDefault()
    if (saving) return
    if (!check.ok) { setError(check.error); return }
    setError('')
    setSaving(true)
    try {
      await onSave({
        items: picked.map(i => ({ id: i.id, payout: num(i.fields[ITEM.OWNER_PAYOUT]) })),
        amount: check.amount, date: check.date, method: check.method, note: check.note,
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="px-3 pb-3 space-y-3">
      <p className="text-sm text-slate-700 bg-blue-50 border border-blue-200 rounded-lg p-2.5">
        This only keeps a record. It doesn't send any money. Pay {name} first, then record it here.
      </p>

      <fieldset disabled={saving}>
        <legend className="text-xs text-slate-500">Items this payment covers</legend>
        <div className="mt-1 rounded-lg border border-slate-200 divide-y divide-slate-100">
          {items.map(i => {
            const payout = num(i.fields[ITEM.OWNER_PAYOUT])
            return (
              <label key={i.id} className="flex items-center gap-3 px-3 py-2.5 min-h-11 text-sm">
                <input
                  type="checkbox" checked={ticked.has(i.id) && payout != null} disabled={payout == null} onChange={() => toggle(i.id)}
                  className="w-5 h-5 shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-slate-900 leading-snug">{itemTitle(i.fields)}</span>
                  <span className="block text-xs text-slate-500">
                    {payout == null
                      ? 'No sale price yet'
                      : <>Sold {money(i.fields[ITEM.SOLD_PRICE])}{i.fields[ITEM.SOLD_DATE] && ` on ${shortDate(i.fields[ITEM.SOLD_DATE])}`}</>}
                  </span>
                </span>
                <span className="font-medium text-slate-900">{money(payout)}</span>
              </label>
            )
          })}
          <div className="flex items-center justify-between px-3 py-2.5 text-sm">
            <span className="text-slate-500">{picked.length} of {items.length} ticked</span>
            <span className="font-semibold text-slate-900">Total {money(total)}</span>
          </div>
        </div>
      </fieldset>

      <fieldset disabled={saving} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="text-xs text-slate-500 min-w-0">
          Amount you paid
          <input type="text" inputMode="decimal" value={amount} onChange={e => setTyped(e.target.value)} className={FIELD} />
        </label>
        <label className="text-xs text-slate-500 min-w-0">
          Date you paid
          <input type="date" value={date} max={localToday()} onChange={e => setDate(e.target.value)} className={`${FIELD} appearance-none`} />
        </label>
        <label className="text-xs text-slate-500 min-w-0">
          How you paid
          <select value={method} onChange={e => setMethod(e.target.value)} className={FIELD}>
            <option value="">Pick one</option>
            {PAYOUT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label className="text-xs text-slate-500 min-w-0 sm:col-span-3">
          Note (optional)
          <input type="text" value={note} maxLength={500} onChange={e => setNote(e.target.value)} className={FIELD} />
        </label>
      </fieldset>

      {check.ok && check.amount !== total && (
        <p className="text-sm text-amber-700">The ticked items add up to {money(total)}, and this records {money(check.amount)}.</p>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="flex-1 h-11 px-3 rounded-lg bg-green-600 text-white text-sm font-medium disabled:opacity-50">
          {saving ? 'Saving…' : check.ok ? `Record ${money(check.amount)} paid` : 'Record payout'}
        </button>
        <button type="button" disabled={saving} onClick={onCancel} className="h-11 px-4 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium disabled:opacity-50">
          Cancel
        </button>
      </div>
    </form>
  )
}
