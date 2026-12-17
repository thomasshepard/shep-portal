import { useCallback, useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import { Package, Link2, ExternalLink, RefreshCw, Search, Check, X, ArrowUp, ArrowDown } from 'lucide-react'
import {
  ITEM, CONSIGNOR, REQUEST, STATUSES, ACTIVE_STATUSES, STATUS_BADGE,
  str, num, arr, money, shortDate, daysUntil, itemTitle, thumbUrl,
  fetchOperatorData, acceptPriceRequest, declinePriceRequest,
} from '../lib/stuff2sold'

const TABS = [
  { key: 'active',   label: 'Active' },
  { key: 'payouts',  label: 'Payouts due' },
  { key: 'requests', label: 'Price requests' },
  { key: 'all',      label: 'All items' },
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

function ItemCard({ item, ownerName }) {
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
              <span className="text-slate-700">Owner gets <span className="font-medium">{money(f[ITEM.OWNER_PAYOUT])}</span></span>
              {status === 'Sold' && f[ITEM.PAYOUT_DUE] && (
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
              {status === 'Intake' && !f[ITEM.APPROVED] && <span className="text-slate-500">Price not approved</span>}
            </>
          )}
          {link && (
            <a href={link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600">
              Listing <ExternalLink size={12} />
            </a>
          )}
        </div>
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

export default function Stuff2Sold() {
  const [data, setData] = useState({ items: [], consignors: [], requests: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('active')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [busyId, setBusyId] = useState('')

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
      .filter(i => str(i.fields[ITEM.STATUS]) === 'Sold')
      .sort((a, b) => str(a.fields[ITEM.PAYOUT_DUE]).localeCompare(str(b.fields[ITEM.PAYOUT_DUE]))),
    [data.items],
  )
  const owedTotal = payoutsDue.reduce((s, i) => s + (num(i.fields[ITEM.OWNER_PAYOUT]) || 0), 0)

  const owedByOwner = useMemo(() => {
    const m = new Map()
    for (const i of payoutsDue) {
      const id = arr(i.fields[ITEM.OWNER])[0] || ''
      const row = m.get(id) || { id, name: ownerNames[id] || 'No owner', total: 0, count: 0 }
      row.total += num(i.fields[ITEM.OWNER_PAYOUT]) || 0
      row.count += 1
      m.set(id, row)
    }
    return [...m.values()].sort((a, b) => b.total - a.total)
  }, [payoutsDue, ownerNames])

  const allItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    return data.items
      .filter(i => !statusFilter || (str(i.fields[ITEM.STATUS]) || 'Intake') === statusFilter)
      .filter(i => !q || `${itemTitle(i.fields)} ${ownerNames[arr(i.fields[ITEM.OWNER])[0]] || ''} #${str(i.fields[ITEM.TAG])}`.toLowerCase().includes(q))
      .sort((a, b) => (num(b.fields[ITEM.TAG]) || 0) - (num(a.fields[ITEM.TAG]) || 0))
  }, [data.items, query, statusFilter, ownerNames])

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

  const listed = active.filter(i => str(i.fields[ITEM.STATUS]) === 'Listed').length
  const counts = { active: active.length, payouts: payoutsDue.length, requests: data.requests.length, all: data.items.length }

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
          <p className={`text-xl font-semibold ${data.requests.length ? 'text-amber-600' : 'text-slate-900'}`}>{data.requests.length}</p>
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
          {tab === 'active' && (
            <div className="space-y-2">
              {active.length === 0 && <p className="text-slate-500 text-sm">No items in hand right now.</p>}
              {active.map(i => <ItemCard key={i.id} item={i} ownerName={ownerOf(i)} />)}
            </div>
          )}

          {tab === 'payouts' && (
            <div className="space-y-4">
              {owedByOwner.length > 0 && (
                <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {owedByOwner.map(o => (
                    <div key={o.id || 'none'} className="flex items-center justify-between px-3 py-2.5 text-sm">
                      <span className="text-slate-800">{o.name} <span className="text-slate-500">· {o.count} item{o.count === 1 ? '' : 's'}</span></span>
                      <span className="font-semibold text-slate-900">{money(o.total)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-2">
                {payoutsDue.length === 0 && <p className="text-slate-500 text-sm">Nothing owed. Every sold item is paid out.</p>}
                {payoutsDue.map(i => <ItemCard key={i.id} item={i} ownerName={ownerOf(i)} />)}
              </div>
            </div>
          )}

          {tab === 'requests' && (
            <div className="space-y-2">
              {data.requests.length === 0 && <p className="text-slate-500 text-sm">No open price requests.</p>}
              {data.requests.map(r => {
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
          )}

          {tab === 'all' && (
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
                {allItems.map(i => <ItemCard key={i.id} item={i} ownerName={ownerOf(i)} />)}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
