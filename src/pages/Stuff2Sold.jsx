import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import { Package, Link2, ExternalLink, RefreshCw, Search, Check, X, ArrowUp, ArrowDown, Copy, Phone, Mail, Pencil } from 'lucide-react'
import {
  ITEM, CONSIGNOR, PAYOUT, REQUEST, PAYOUT_METHODS, OWN_CONSIGNOR_ID, STATUSES, ACTIVE_STATUSES, STATUS_BADGE,
  str, num, arr, money, shortDate, daysUntil, itemTitle, thumbUrl,
  fetchOperatorData, markItemSold, updateConsignorPayout, acceptPriceRequest, declinePriceRequest,
  recordPayout, finishPayout,
} from '../lib/stuff2sold'
import { validateSale, saleDefaults, localToday } from '../lib/stuff2soldSale'
import { isOwed, isOwn, payoutTotal, unfinishedPayouts, payoutNotice } from '../lib/stuff2soldPayout'
import RecordPayoutForm from '../components/RecordPayoutForm'

const SIGNOFF = [
  { key: 'attention', label: 'Needs attention' },
  { key: 'approved',  label: 'Approved' },
  { key: 'all',       label: 'All' },
]

const TABS = [
  { key: 'items',      label: 'Items' },
  { key: 'consignors', label: 'Consignors' },
  { key: 'payouts',    label: 'Payouts' },
  { key: 'requests',   label: 'Price requests' },
]

function Thumb({ src }) {
  if (!src) {
    return (
      <div className="w-16 h-16 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
        <Package size={22} className="text-slate-400" />
      </div>
    )
  }
  return <img src={src} alt="" loading="lazy" className="w-16 h-16 rounded-lg object-cover shrink-0 bg-slate-100" />
}

function SaleForm({ item, onSaved, onCancel }) {
  const f = item.fields
  const start = saleDefaults({ soldPrice: num(f[ITEM.SOLD_PRICE]), soldDate: str(f[ITEM.SOLD_DATE]).slice(0, 10), listPrice: num(f[ITEM.LIST_PRICE]) })
  const [price, setPrice] = useState(start.price)
  const [date, setDate] = useState(start.date)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async (e) => {
    e.preventDefault()
    const v = validateSale({ price, date })
    if (!v.ok) { setError(v.error); return }
    setSaving(true)
    setError('')
    try {
      const record = await markItemSold(item.id, v)
      toast.success('Sale saved')
      onSaved(record)
    } catch (err) {
      setError(err.message || 'Could not save the sale')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={save} className="mt-2 pt-2 border-t border-slate-100 flex flex-wrap items-end gap-2">
      <label className="text-xs text-slate-500">
        Sold for
        <input
          type="text" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} placeholder="$"
          className="block w-24 mt-0.5 px-2 py-1.5 border border-slate-300 rounded-lg text-sm text-slate-900"
        />
      </label>
      <label className="text-xs text-slate-500">
        Date
        <input
          type="date" value={date} max={localToday()} onChange={e => setDate(e.target.value)}
          className="block mt-0.5 px-2 py-1.5 border border-slate-300 rounded-lg text-sm text-slate-900"
        />
      </label>
      <button type="submit" disabled={saving} className="px-3 py-1.5 rounded-lg bg-green-600 text-white text-sm font-medium disabled:opacity-50">
        {saving ? 'Saving…' : 'Save sale'}
      </button>
      <button type="button" disabled={saving} onClick={onCancel} className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-sm">
        Cancel
      </button>
      {error && <p className="w-full text-xs text-red-600">{error}</p>}
    </form>
  )
}

function ItemCard({ item, ownerName, onSaleSaved }) {
  const [selling, setSelling] = useState(false)
  const f = item.fields
  const status = str(f[ITEM.STATUS]) || 'Intake'
  const sold = status === 'Sold' || status === 'Paid out'
  const left = status === 'Listed' ? daysUntil(f[ITEM.LISTING_ENDS]) : null
  const link = str(f[ITEM.LISTING_LINK])
  const tag = num(f[ITEM.TAG])

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-3 flex gap-3">
      <Thumb src={thumbUrl(f)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium text-slate-900 leading-snug line-clamp-2">{itemTitle(f)}</p>
          <span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${STATUS_BADGE[status] || 'bg-slate-100 text-slate-700'}`}>{status}</span>
        </div>
        <p className="text-xs text-slate-500 mt-0.5">
          {tag != null && <>#{tag} · </>}{ownerName || 'No owner'}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-sm">
          {sold ? (
            <>
              <span className="text-slate-700">Sold {money(f[ITEM.SOLD_PRICE])}</span>
              {isOwn(item)
                ? <span className="text-slate-500">Yours, nothing owed</span>
                : <span className="text-slate-700">Owner gets <span className="font-medium">{money(f[ITEM.OWNER_PAYOUT])}</span></span>}
              {status === 'Sold' && !isOwn(item) && f[ITEM.PAYOUT_DUE] && (
                <span className={daysUntil(f[ITEM.PAYOUT_DUE]) < 0 ? 'text-red-600 font-medium' : 'text-slate-500'}>
                  Pay by {shortDate(f[ITEM.PAYOUT_DUE])}
                </span>
              )}
            </>
          ) : (
            <>
              <span className="font-medium text-slate-900">{money(f[ITEM.LIST_PRICE])}</span>
              {num(f[ITEM.FLOOR]) != null && <span className="text-slate-500">Floor {money(f[ITEM.FLOOR])}</span>}
              {left != null && (
                <span className={left <= 5 ? 'text-amber-700 font-medium' : 'text-slate-500'}>
                  {left < 0 ? `Ended ${-left}d ago` : `${left}d left`}
                </span>
              )}
              {f[ITEM.OWNER_OK] && <span className="text-green-700">Owner approved</span>}
              {status === 'Intake' && !f[ITEM.APPROVED] && <span className="text-slate-500">Price not approved</span>}
            </>
          )}
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600">
              Listing <ExternalLink size={12} />
            </a>
          )}
          {ACTIVE_STATUSES.includes(status) && !selling && (
            <button type="button" onClick={() => setSelling(true)} className="px-2.5 py-1 rounded-lg bg-green-600 text-white text-xs font-medium">
              Mark sold
            </button>
          )}
          {status === 'Sold' && !selling && (
            <button type="button" onClick={() => setSelling(true)} className="text-xs text-blue-600">Edit sale</button>
          )}
        </div>
        {selling && (
          <SaleForm item={item} onCancel={() => setSelling(false)} onSaved={(rec) => { setSelling(false); onSaleSaved?.(rec) }} />
        )}
      </div>
    </div>
  )
}

function RequestCard({ request, item, ownerName, busy, onAccept, onDecline }) {
  const f = request.fields
  const raise = str(f[REQUEST.DIRECTION]) === 'Raise'
  const note = str(f[REQUEST.NOTE]).trim()
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-3">
      <div className="flex gap-3">
        <Thumb src={item ? thumbUrl(item.fields) : ''} />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-slate-900 leading-snug">{item ? itemTitle(item.fields) : 'Item not found'}</p>
          <p className="text-xs text-slate-500 mt-0.5">{ownerName || 'Unknown owner'}</p>
          <p className="text-sm mt-1.5 flex items-center gap-1.5">
            {raise ? <ArrowUp size={14} className="text-green-600" /> : <ArrowDown size={14} className="text-amber-600" />}
            <span>{raise ? 'Raise' : 'Lower'} from {item ? money(item.fields[ITEM.LIST_PRICE]) : '—'} to</span>
            <span className="font-semibold">{money(f[REQUEST.PRICE])}</span>
          </p>
          {note && <p className="text-sm text-slate-600 mt-1 whitespace-pre-line">“{note}”</p>}
        </div>
      </div>
      <div className="flex gap-2 mt-3">
        <button
          type="button" disabled={busy || !item} onClick={onAccept}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-green-600 text-white text-sm font-medium disabled:opacity-50"
        >
          <Check size={16} /> Accept
        </button>
        <button
          type="button" disabled={busy} onClick={onDecline}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium disabled:opacity-50"
        >
          <X size={16} /> Decline
        </button>
      </div>
      <p className="text-xs text-slate-500 mt-2">Accept sets the item's Asking price. Update the Marketplace listing yourself.</p>
    </div>
  )
}

function ConsignorCard({ consignor, onSaved }) {
  const f = consignor.fields
  const name = str(f[CONSIGNOR.NAME]).trim() || 'Unnamed consignor'
  const phone = str(f[CONSIGNOR.PHONE]).trim()
  const email = str(f[CONSIGNOR.EMAIL]).trim()
  const method = str(f[CONSIGNOR.METHOD]).trim()
  const handle = str(f[CONSIGNOR.HANDLE]).trim()
  const notes = str(f[CONSIGNOR.NOTES]).trim()
  const owed = consignor.id === OWN_CONSIGNOR_ID ? 0 : num(f[CONSIGNOR.OWED_NOW]) // Airtable's total counts his own items

  const [editing, setEditing] = useState(false)
  const [draftMethod, setDraftMethod] = useState(method)
  const [draftHandle, setDraftHandle] = useState(handle)
  const [saving, setSaving] = useState(false)

  function openEdit() {
    setDraftMethod(method)
    setDraftHandle(handle)
    setEditing(true)
  }

  async function save() {
    setSaving(true)
    try {
      await updateConsignorPayout(consignor.id, { method: draftMethod, handle: draftHandle })
      toast.success('Payout info saved')
      setEditing(false)
      await onSaved()
    } catch (e) {
      toast.error(e.message || 'Could not save payout info')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-slate-900 leading-snug">{name}</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1 text-sm">
            {phone && (
              <a href={`tel:${phone.replace(/[^+\d]/g, '') || phone}`} className="inline-flex items-center gap-1 text-blue-600">
                <Phone size={13} /> {phone}
              </a>
            )}
            {email && (
              <a href={`mailto:${email}`} className="inline-flex items-center gap-1 text-blue-600 break-all">
                <Mail size={13} /> {email}
              </a>
            )}
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-xs text-slate-500">Owed now</p>
          <p className={`text-base font-semibold ${owed > 0 ? 'text-amber-700' : 'text-slate-900'}`}>{money(owed ?? 0)}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-700">
        <span><span className="text-slate-500">Method:</span> {method || '—'}</span>
        <span><span className="text-slate-500">Handle:</span> {handle || '—'}</span>
      </div>

      {notes && <p className="text-sm text-slate-600 whitespace-pre-line">{notes}</p>}

      {editing ? (
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="text-xs text-slate-500">
              Payout method
              <select
                value={draftMethod} onChange={e => setDraftMethod(e.target.value)}
                className="mt-1 w-full px-2.5 py-2 rounded-lg border border-slate-300 text-base sm:text-sm bg-white text-slate-900"
              >
                <option value="">Not set</option>
                {PAYOUT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </label>
            <label className="text-xs text-slate-500">
              App handle
              <input
                type="text" value={draftHandle} onChange={e => setDraftHandle(e.target.value)}
                placeholder="@handle, email, or phone"
                className="mt-1 w-full px-2.5 py-2 rounded-lg border border-slate-300 text-base sm:text-sm text-slate-900"
              />
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="button" disabled={saving} onClick={save}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium disabled:opacity-50"
            >
              <Check size={14} /> {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              type="button" disabled={saving} onClick={() => setEditing(false)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="pt-1">
          <button
            type="button" onClick={openEdit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium"
          >
            <Pencil size={13} /> Edit payout
          </button>
        </div>
      )}
    </div>
  )
}

function PayoutNotice({ notice, onClose }) {
  const ref = useRef(null)
  // On a phone the form that was just saved can be well below this.
  useEffect(() => { ref.current?.scrollIntoView({ block: 'center' }) }, [notice])
  const good = notice.tone === 'good'
  return (
    <div
      ref={ref} role="alert"
      className={`flex items-start gap-2 rounded-xl border p-3 text-sm ${good ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-700'}`}
    >
      <div className="min-w-0 flex-1">
        <p>{notice.text}</p>
        {notice.list.length > 0 && (
          <ul className="list-disc pl-5 mt-1.5 space-y-0.5">{notice.list.map(line => <li key={line}>{line}</li>)}</ul>
        )}
      </div>
      <button type="button" onClick={onClose} aria-label="Dismiss" className="w-11 h-11 -m-2 shrink-0 flex items-center justify-center">
        <X size={16} />
      </button>
    </div>
  )
}

/** A recorded payout whose items didn't all get marked Paid out. */
function UnfinishedPayout({ name, amount, items, busy, onFinish }) {
  return (
    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm space-y-2">
      <p className="font-medium text-amber-800">Finish recording {amount} to {name}</p>
      <p className="text-slate-700">This payout is saved, but {items.length === 1 ? 'this item still says' : 'these items still say'} Sold:</p>
      <ul className="list-disc pl-5 text-slate-700">{items.map(i => <li key={i.id}>{itemTitle(i.fields)}</li>)}</ul>
      <button type="button" disabled={busy} onClick={onFinish} className="w-full h-11 rounded-lg bg-blue-600 text-white font-medium disabled:opacity-50">
        {busy ? 'Saving…' : 'Finish: mark Paid out'}
      </button>
    </div>
  )
}

export default function Stuff2Sold() {
  const [data, setData] = useState({ items: [], consignors: [], payouts: [], requests: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('items')
  const [itemsView, setItemsView] = useState('active')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [signoff, setSignoff] = useState('attention')
  const [busyId, setBusyId] = useState('')
  const [payingOwner, setPayingOwner] = useState('')
  const [notice, setNotice] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await fetchOperatorData())
    } catch (e) {
      setError(e.message || 'Could not load Stuff2Sold')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  // Merge the saved record, then refetch quietly (no loading flash).
  const onSaleSaved = useCallback(async (record) => {
    if (record?.id) {
      setData(d => ({ ...d, items: d.items.map(i => (i.id === record.id ? { ...i, fields: { ...i.fields, ...record.fields } } : i)) }))
    }
    try { setData(await fetchOperatorData()) } catch { /* keep the merged copy */ }
  }, [])

  const ownerNames = useMemo(
    () => Object.fromEntries(data.consignors.map(c => [c.id, str(c.fields[CONSIGNOR.NAME])])),
    [data.consignors],
  )
  const itemsById = useMemo(() => Object.fromEntries(data.items.map(i => [i.id, i])), [data.items])
  const ownerOf = (item) => ownerNames[arr(item.fields[ITEM.OWNER])[0]] || ''

  const active = useMemo(() => {
    const rank = (s) => ACTIVE_STATUSES.indexOf(s)
    return data.items
      .filter(i => ACTIVE_STATUSES.includes(str(i.fields[ITEM.STATUS]) || 'Intake'))
      .sort((a, b) => {
        const sa = str(a.fields[ITEM.STATUS]) || 'Intake'
        const sb = str(b.fields[ITEM.STATUS]) || 'Intake'
        if (sa !== sb) return rank(sa) - rank(sb)
        if (sa === 'Listed') return str(a.fields[ITEM.LISTING_ENDS]).localeCompare(str(b.fields[ITEM.LISTING_ENDS]))
        return str(a.fields[ITEM.INTAKE_DATE]).localeCompare(str(b.fields[ITEM.INTAKE_DATE]))
      })
  }, [data.items])

  const payoutsDue = useMemo(
    () => data.items
      .filter(isOwed)
      .sort((a, b) => str(a.fields[ITEM.PAYOUT_DUE]).localeCompare(str(b.fields[ITEM.PAYOUT_DUE]))),
    [data.items],
  )
  const owedTotal = payoutTotal(payoutsDue)
  const unfinished = useMemo(() => unfinishedPayouts(data.items, data.payouts), [data.items, data.payouts])

  const owedByOwner = useMemo(() => {
    const m = new Map()
    for (const i of payoutsDue) {
      const id = arr(i.fields[ITEM.OWNER])[0] || ''
      if (!m.has(id)) m.set(id, [])
      m.get(id).push(i)
    }
    return [...m]
      .map(([id, items]) => ({ id, name: ownerNames[id] || 'No owner', items, total: payoutTotal(items) }))
      .sort((a, b) => b.total - a.total)
  }, [payoutsDue, ownerNames])
  const savedMethods = useMemo(
    () => Object.fromEntries(data.consignors.map(c => [c.id, str(c.fields[CONSIGNOR.METHOD])])),
    [data.consignors],
  )

  const allItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.items
      .filter(i => !statusFilter || (str(i.fields[ITEM.STATUS]) || 'Intake') === statusFilter)
      .filter(i => !q || `${itemTitle(i.fields)} ${ownerNames[arr(i.fields[ITEM.OWNER])[0]] || ''} #${str(i.fields[ITEM.TAG])}`.toLowerCase().includes(q))
      .sort((a, b) => (num(b.fields[ITEM.TAG]) || 0) - (num(a.fields[ITEM.TAG]) || 0))
  }, [data.items, query, statusFilter, ownerNames])

  const consignorsSorted = useMemo(
    () => [...data.consignors].sort((a, b) => str(a.fields[CONSIGNOR.NAME]).localeCompare(str(b.fields[CONSIGNOR.NAME]))),
    [data.consignors],
  )

  const paidHistory = useMemo(
    () => [...data.payouts].sort((a, b) => str(b.fields[PAYOUT.PAID_DATE]).localeCompare(str(a.fields[PAYOUT.PAID_DATE]))),
    [data.payouts],
  )

  const openRequests = useMemo(
    () => data.requests.filter(r => {
      const st = str(r.fields[REQUEST.STATUS])
      return !st || st === 'New'
    }),
    [data.requests],
  )

  // An open price request needs a decision even if the owner had approved the item.
  const bySignoff = useMemo(() => {
    const asked = new Set(openRequests.flatMap(r => arr(r.fields[REQUEST.ITEM])))
    const approved = active.filter(i => i.fields[ITEM.OWNER_OK] && !asked.has(i.id))
    return { all: active, approved, attention: active.filter(i => !approved.includes(i)) }
  }, [active, openRequests])
  const shown = bySignoff[signoff]

  const requestHistory = useMemo(
    () => data.requests
      .filter(r => {
        const st = str(r.fields[REQUEST.STATUS])
        return st === 'Accepted' || st === 'Declined'
      })
      .sort((a, b) => str(b.fields[REQUEST.CREATED]).localeCompare(str(a.fields[REQUEST.CREATED])))
      .slice(0, 20),
    [data.requests],
  )

  async function copyPayoutFormLink() {
    const link = `${window.location.origin}${window.location.pathname}#/s2s-payout`
    try {
      await navigator.clipboard.writeText(link)
      toast.success('Payout form link copied')
    } catch {
      toast.error('Could not copy link')
    }
  }

  async function decide(request, accept) {
    setBusyId(request.id)
    try {
      if (accept) await acceptPriceRequest(request)
      else await declinePriceRequest(request)
      toast.success(accept ? 'Price updated' : 'Request declined')
      await load()
    } catch (e) {
      toast.error(e.message || 'Could not save')
    } finally {
      setBusyId('')
    }
  }

  async function showPayoutResult(result, what) {
    setNotice(payoutNotice(result, { what, items: data.items }))
    // Show saved items as paid even if the refetch below fails.
    if (result.payoutId) {
      const saved = new Set(result.ids)
      const paid = (id) => result.status === 'done' || (result.status === 'partial' && !result.left.includes(id))
      setData(d => ({
        ...d,
        items: d.items.map(i => (saved.has(i.id)
          ? { ...i, fields: { ...i.fields, [ITEM.PAYOUTS]: [result.payoutId], ...(paid(i.id) ? { [ITEM.STATUS]: 'Paid out' } : {}) } }
          : i)),
      }))
      setPayingOwner('')
    }
    try { setData(await fetchOperatorData()) } catch { /* keep what we have; every save rereads Airtable first */ }
  }

  async function savePayout(owner, plan) {
    setBusyId(owner.id)
    try {
      const result = await recordPayout({ ...plan, ownerId: owner.id, ownerName: owner.name })
      await showPayoutResult(result, `${money(plan.amount)} to ${owner.name}`)
    } finally {
      setBusyId('')
    }
  }

  const payoutLabel = ({ payout }) => ({
    name: ownerNames[arr(payout?.fields[PAYOUT.OWNER])[0]] || 'the owner',
    amount: payout ? money(payout.fields[PAYOUT.AMOUNT]) : 'the payout',
  })

  async function completePayout(group) {
    const { name, amount } = payoutLabel(group)
    setBusyId(group.id)
    try {
      await showPayoutResult(await finishPayout(group.id), `${amount} to ${name}`)
    } finally {
      setBusyId('')
    }
  }

  const listed = active.filter(i => str(i.fields[ITEM.STATUS]) === 'Listed').length
  const counts = {
    items: data.items.length,
    consignors: data.consignors.length,
    payouts: payoutsDue.length + unfinished.length,
    requests: openRequests.length,
  }

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <Package className="text-blue-600" size={24} />
          <h1 className="text-xl font-semibold text-slate-900">Stuff2Sold</h1>
        </div>
        <div className="flex gap-2">
          <Link
            to="/stuff2sold/links"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700"
          >
            <Link2 size={14} /> Review links
          </Link>
          <button
            type="button" onClick={load} disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-700 disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 mb-4">
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-xs text-slate-500">Listed now</p>
          <p className="text-xl font-semibold text-slate-900">{listed}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-xs text-slate-500">Owed to owners</p>
          <p className="text-xl font-semibold text-slate-900">{money(owedTotal)}</p>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-3">
          <p className="text-xs text-slate-500">Price requests</p>
          <p className={`text-xl font-semibold ${openRequests.length ? 'text-amber-600' : 'text-slate-900'}`}>{openRequests.length}</p>
        </div>
      </div>

      <div className="flex gap-1 overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0 mb-4">
        {TABS.map(t => (
          <button
            key={t.key} type="button" onClick={() => setTab(t.key)}
            className={`px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap ${tab === t.key ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}`}
          >
            {t.label} <span className="opacity-70">{counts[t.key]}</span>
          </button>
        ))}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm mb-4">
          {error}
          {/not authorized|permission|INVALID_PERMISSIONS|NOT_FOUND/i.test(error) && (
            <p className="mt-1">The portal's Airtable token may not have access to the Stuff2Sold base yet.</p>
          )}
        </div>
      )}

      {loading && !data.items.length ? (
        <p className="text-slate-500 text-sm">Loading…</p>
      ) : (
        <>
          {tab === 'items' && (
            <div className="space-y-3">
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                <button
                  type="button" onClick={() => setItemsView('active')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium ${itemsView === 'active' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
                >
                  Active <span className="opacity-70">{active.length}</span>
                </button>
                <button
                  type="button" onClick={() => setItemsView('all')}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium ${itemsView === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
                >
                  All items <span className="opacity-70">{data.items.length}</span>
                </button>
              </div>

              {itemsView === 'active' ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {SIGNOFF.map(s => (
                      <button
                        key={s.key} type="button" onClick={() => setSignoff(s.key)} aria-pressed={signoff === s.key}
                        className={`px-3 py-1.5 rounded-full text-sm font-medium border ${signoff === s.key ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-200 bg-white text-slate-600'}`}
                      >
                        {s.label} <span className="opacity-70">{bySignoff[s.key].length}</span>
                      </button>
                    ))}
                  </div>
                  {shown.length === 0 && (
                    <p className="text-slate-500 text-sm">
                      {active.length === 0 ? 'No items in hand right now.' : signoff === 'approved' ? 'Nothing approved yet.' : 'Nothing needs attention.'}
                    </p>
                  )}
                  {shown.map(i => <ItemCard key={i.id} item={i} ownerName={ownerOf(i)} onSaleSaved={onSaleSaved} />)}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        value={query} onChange={e => setQuery(e.target.value)} placeholder="Search item, owner or tag #"
                        className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 text-base sm:text-sm"
                      />
                    </div>
                    <select
                      value={statusFilter} onChange={e => setStatusFilter(e.target.value)}
                      className="px-2 py-2.5 rounded-lg border border-slate-300 text-base sm:text-sm bg-white"
                    >
                      <option value="">All statuses</option>
                      {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    {allItems.length === 0 && <p className="text-slate-500 text-sm">No items match.</p>}
                    {allItems.map(i => <ItemCard key={i.id} item={i} ownerName={ownerOf(i)} onSaleSaved={onSaleSaved} />)}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'consignors' && (
            <div className="space-y-3">
              <div className="flex justify-end">
                <button
                  type="button" onClick={copyPayoutFormLink}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700"
                >
                  <Copy size={14} /> Copy payout form link
                </button>
              </div>
              <div className="space-y-2">
                {consignorsSorted.length === 0 && <p className="text-slate-500 text-sm">No consignors yet.</p>}
                {consignorsSorted.map(c => <ConsignorCard key={c.id} consignor={c} onSaved={load} />)}
              </div>
            </div>
          )}

          {tab === 'payouts' && (
            <div className="space-y-4">
              {notice && <PayoutNotice notice={notice} onClose={() => setNotice(null)} />}
              {unfinished.map(u => (
                <UnfinishedPayout key={u.id} {...payoutLabel(u)} items={u.items} busy={!!busyId} onFinish={() => completePayout(u)} />
              ))}
              {owedByOwner.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {owedByOwner.map(o => (
                    <div key={o.id || 'none'}>
                      <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                        <div className="min-w-0">
                          <p className="text-slate-800">{o.name} <span className="text-slate-500">· {o.items.length} item{o.items.length === 1 ? '' : 's'}</span></p>
                          <p className="font-semibold text-slate-900">{money(o.total)}</p>
                        </div>
                        {!o.id && <span className="text-xs text-slate-500 text-right">Add the owner in Airtable first</span>}
                        {o.id && payingOwner !== o.id && (
                          <button
                            type="button" disabled={!!busyId} onClick={() => { setNotice(null); setPayingOwner(o.id) }}
                            className="h-11 px-3 shrink-0 rounded-lg bg-green-600 text-white text-sm font-medium disabled:opacity-50"
                          >
                            Record payout
                          </button>
                        )}
                      </div>
                      {o.id && payingOwner === o.id && (
                        <RecordPayoutForm
                          name={o.name} method={savedMethods[o.id]} items={o.items}
                          onSave={plan => savePayout(o, plan)} onCancel={() => setPayingOwner('')}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-2">
                {payoutsDue.length === 0 && !unfinished.length && <p className="text-slate-500 text-sm">Nothing owed. Every seller's sold item is paid out.</p>}
                {payoutsDue.map(i => <ItemCard key={i.id} item={i} ownerName={ownerOf(i)} onSaleSaved={onSaleSaved} />)}
              </div>

              <div className="pt-2 space-y-2">
                <h2 className="text-sm font-semibold text-slate-700">Paid history</h2>
                {paidHistory.length === 0 ? (
                  <p className="text-slate-500 text-sm">No payouts recorded yet.</p>
                ) : (
                  <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {paidHistory.map(p => {
                      const f = p.fields
                      const owner = ownerNames[arr(f[PAYOUT.OWNER])[0]] || 'No owner'
                      const paidDate = str(f[PAYOUT.PAID_DATE]).slice(0, 10)
                      const method = str(f[PAYOUT.METHOD]).trim()
                      const notes = str(f[PAYOUT.NOTES]).trim()
                      return (
                        <div key={p.id} className="px-3 py-2.5 text-sm">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-slate-900">{owner}</span>
                            <span className="font-semibold text-slate-900">{money(f[PAYOUT.AMOUNT])}</span>
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                            {paidDate && <span>{paidDate}</span>}
                            {method && <span>{method}</span>}
                          </div>
                          {notes && <p className="text-xs text-slate-600 mt-1 whitespace-pre-line">{notes}</p>}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'requests' && (
            <div className="space-y-4">
              <div className="space-y-2">
                {openRequests.length === 0 && <p className="text-slate-500 text-sm">No open price requests.</p>}
                {openRequests.map(r => {
                  const item = itemsById[arr(r.fields[REQUEST.ITEM])[0]]
                  return (
                    <RequestCard
                      key={r.id} request={r} item={item} ownerName={item ? ownerOf(item) : ''}
                      busy={busyId === r.id}
                      onAccept={() => decide(r, true)}
                      onDecline={() => decide(r, false)}
                    />
                  )
                })}
              </div>

              {requestHistory.length > 0 && (
                <div className="pt-2 space-y-2">
                  <h2 className="text-sm font-semibold text-slate-700">History</h2>
                  <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                    {requestHistory.map(r => {
                      const f = r.fields
                      const item = itemsById[arr(f[REQUEST.ITEM])[0]]
                      const st = str(f[REQUEST.STATUS])
                      const raise = str(f[REQUEST.DIRECTION]) === 'Raise'
                      const note = str(f[REQUEST.NOTE]).trim()
                      const created = str(f[REQUEST.CREATED]).slice(0, 10)
                      return (
                        <div key={r.id} className="px-3 py-2.5 text-sm">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-medium text-slate-900 leading-snug">{item ? itemTitle(item.fields) : 'Item not found'}</p>
                            <span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${st === 'Accepted' ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-700'}`}>
                              {st}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {item ? ownerOf(item) || 'Unknown owner' : 'Unknown owner'}
                            {' · '}{raise ? 'Raise' : 'Lower'} to {money(f[REQUEST.PRICE])}
                            {created && <> · {created}</>}
                          </p>
                          {note && <p className="text-xs text-slate-600 mt-1 whitespace-pre-line">“{note}”</p>}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
