// What a Stuff2Sold consignor sees: only their own items and payouts, built by
// the stuff2sold-consignor edge function. Rendered outside the main Layout
// (no sidebar), and ProtectedRoute keeps consignor accounts on this page.
import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { Package, ExternalLink, LogOut, ArrowUp, ArrowDown } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { STATUS_BADGE, money, shortDate, fetchMyItems, sendPriceRequest } from '../lib/stuff2sold'

const OPEN_STATUSES = ['Intake', 'Ready to list', 'Listed', 'Pending pickup']

// Plain words for each status, from the owner's side.
const STATUS_HELP = {
  'Intake':         'Received, getting it ready',
  'Ready to list':  'Priced, going up soon',
  'Listed':         'For sale now',
  'Pending pickup': 'A buyer is coming for it',
  'Sold':           'Sold, payment on the way',
  'Paid out':       'Sold and paid',
  'Returned':       'Returned to you',
  'Donated':        'Donated',
}

function PriceRequestForm({ item, onDone, onCancel }) {
  const [direction, setDirection] = useState('Lower')
  const [price, setPrice] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e) {
    e.preventDefault()
    const n = Math.round(Number(price))
    if (!Number.isFinite(n) || n < 1) { toast.error('Enter a price in whole dollars'); return }
    if (item.price != null && direction === 'Raise' && n <= item.price) { toast.error('A raise should be above the current price'); return }
    if (item.price != null && direction === 'Lower' && n >= item.price) { toast.error('A lower price should be below the current price'); return }
    setSaving(true)
    try {
      await sendPriceRequest({ itemId: item.id, direction, price: n, note: note.trim() })
      toast.success('Sent. Thomas will look at it and let you know.')
      onDone()
    } catch (err) {
      toast.error(err.message || 'Could not send')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 border-t border-slate-100 pt-3 space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {['Lower', 'Raise'].map(d => (
          <button
            key={d} type="button" onClick={() => setDirection(d)}
            className={`py-2.5 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-1.5 border ${direction === d ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-300'}`}
          >
            {d === 'Lower' ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
            {d === 'Lower' ? 'Lower it' : 'Raise it'}
          </button>
        ))}
      </div>
      <label className="block">
        <span className="text-sm text-slate-700">New price</span>
        <div className="relative mt-1">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">$</span>
          <input
            type="number" inputMode="numeric" min="1" step="1" required value={price} onChange={e => setPrice(e.target.value)}
            className="w-full pl-7 pr-3 py-2.5 rounded-lg border border-slate-300 text-base"
          />
        </div>
      </label>
      <label className="block">
        <span className="text-sm text-slate-700">Note (optional)</span>
        <textarea
          value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={2}
          placeholder={direction === 'Lower' ? 'I just want it gone' : 'It cost a lot new'}
          className="w-full mt-1 px-3 py-2 rounded-lg border border-slate-300 text-base"
        />
      </label>
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="flex-1 py-2.5 rounded-lg bg-blue-600 text-white text-sm font-medium disabled:opacity-50">
          {saving ? 'Sending…' : 'Send request'}
        </button>
        <button type="button" onClick={onCancel} className="px-4 py-2.5 rounded-lg border border-slate-300 text-slate-700 text-sm">Cancel</button>
      </div>
    </form>
  )
}

function ItemRow({ item, open, onToggle, onSent }) {
  const sold = item.status === 'Sold' || item.status === 'Paid out'
  const canAsk = OPEN_STATUSES.includes(item.status) && !item.pendingRequest
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-3">
      <div className="flex gap-3">
        {item.photo
          ? <img src={item.photo} alt="" loading="lazy" className="w-20 h-20 rounded-lg object-cover shrink-0 bg-slate-100" />
          : <div className="w-20 h-20 rounded-lg bg-slate-100 flex items-center justify-center shrink-0"><Package className="text-slate-400" /></div>}
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-900 leading-snug">{item.title}</p>
          <span className={`inline-block text-xs px-2 py-0.5 rounded-full mt-1 ${STATUS_BADGE[item.status] || 'bg-slate-100 text-slate-700'}`}>{item.status}</span>
          <p className="text-xs text-slate-500 mt-1">{STATUS_HELP[item.status] || ''}</p>
          <div className="text-sm mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
            {sold ? (
              <>
                <span>Sold for {money(item.soldPrice)}{item.soldDate ? ` on ${shortDate(item.soldDate)}` : ''}</span>
                <span className="font-medium">You get {money(item.payout)}</span>
              </>
            ) : (
              <span className="font-medium">{money(item.price)}</span>
            )}
            {item.listingLink && (
              <a href={item.listingLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600">
                See listing <ExternalLink size={12} />
              </a>
            )}
          </div>
        </div>
      </div>
      {item.pendingRequest && (
        <p className="text-sm text-amber-700 mt-2">
          You asked to {item.pendingRequest.direction === 'Raise' ? 'raise' : 'lower'} it to {money(item.pendingRequest.price)}. Waiting on Thomas.
        </p>
      )}
      {canAsk && !open && (
        <button type="button" onClick={onToggle} className="mt-3 w-full py-2.5 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium">
          Ask for a different price
        </button>
      )}
      {canAsk && open && <PriceRequestForm item={item} onCancel={onToggle} onDone={onSent} />}
    </div>
  )
}

export default function Stuff2SoldConsignor() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState('')

  const load = useCallback(() => {
    return fetchMyItems().then(
      (next) => { setData(next); setError('') },
      (e) => setError(e.message || 'Could not load your items'),
    )
  }, [])

  useEffect(() => { load() }, [load])

  const items = data?.items || []
  const current = items.filter(i => OPEN_STATUSES.includes(i.status))
  const done = items.filter(i => !OPEN_STATUSES.includes(i.status))

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Package className="text-blue-600" size={22} />
            <span className="font-semibold text-slate-900">Stuff2Sold</span>
          </div>
          <button type="button" onClick={() => supabase.auth.signOut()} className="inline-flex items-center gap-1 text-sm text-slate-600">
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 py-4 space-y-4">
        {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm">{error}</div>}
        {!data && !error && <p className="text-slate-500 text-sm">Loading your items…</p>}

        {data && (
          <>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">Hi {data.name}</h1>
              <p className="text-sm text-slate-600">Here's everything you've left with Stuff2Sold.</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Owed to you now</p>
                <p className="text-xl font-semibold text-slate-900">{money(data.owedNow || 0)}</p>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-3">
                <p className="text-xs text-slate-500">Paid to you so far</p>
                <p className="text-xl font-semibold text-slate-900">{money(data.paidTotal || 0)}</p>
              </div>
            </div>

            <section className="space-y-2">
              <h2 className="text-sm font-semibold text-slate-700">For sale ({current.length})</h2>
              {current.length === 0 && <p className="text-sm text-slate-500">Nothing for sale right now.</p>}
              {current.map(i => (
                <ItemRow
                  key={i.id} item={i} open={openId === i.id}
                  onToggle={() => setOpenId(openId === i.id ? '' : i.id)}
                  onSent={() => { setOpenId(''); load() }}
                />
              ))}
            </section>

            {done.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-slate-700">Sold and finished ({done.length})</h2>
                {done.map(i => <ItemRow key={i.id} item={i} open={false} onToggle={() => {}} onSent={() => {}} />)}
              </section>
            )}

            {data.payouts?.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold text-slate-700">Payments to you</h2>
                <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {data.payouts.map(p => (
                    <div key={p.id} className="flex items-center justify-between px-3 py-2.5 text-sm">
                      <span className="text-slate-700">{p.paidDate ? shortDate(p.paidDate) : 'Date not set'}{p.method ? ` · ${p.method}` : ''}</span>
                      <span className="font-medium text-slate-900">{money(p.amount)}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  )
}
