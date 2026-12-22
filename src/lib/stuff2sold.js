// Stuff2Sold — consignment selling (Thomas lists neighbors' items on
// Marketplace, keeps a cut, pays the owner). Data lives in its own Airtable
// base. The operator page reads and writes it through airtable-proxy (admin
// only, see BASE_RULES there). Consignors never touch Airtable: their page
// calls the stuff2sold-consignor edge function, which only returns their rows.
//
// Reads and writes by field ID (returnFieldsByFieldId=true), like jobSearch.js.

import { airtableFetch } from './airtable.js'
import { supabase } from './supabase'

export const S2S_BASE_ID = 'appWI1eTJsaNLu5EY'
export const TABLES = {
  ITEMS: 'tbl64TlJvUQwhEm2A',
  CONSIGNORS: 'tblgpgMRwaghF0uNh',
  PAYOUTS: 'tblQ6wxC5J7J4IjhQ',
  PRICE_REQUESTS: 'tblp0kcpEGa0PU7RA',
}

export const ITEM = {
  NAME:          'fldmi6TN4gAnOWFiI',
  TAG:           'fldKF2K3BkKjZPvR7',
  PHOTOS:        'flduBUVj9LBhj9Ijg',
  OWNER:         'fldkJLrlZVlFqQv7X',
  STATUS:        'fldWvczGMShD6lWIT',
  CONDITION:     'fldQyEdpcnY2fNa87',
  TITLE_AI:      'fldIx4Io3oM8jKoQR',
  TITLE_BACKUP:  'fldpxz2uR3H2akBke',
  ASKING:        'fldafVvO32OJoaYAi',
  LIST_PRICE:    'fldAu0Dfslb84FFwz', // formula: Asking price, else AI price
  APPROVED:      'fld0RhGgVNKhtiNEc',
  OWNER_OK:      'fldr3Sj4O57axOKa9', // the owner's sign-off from their price page
  FLOOR:         'fldGs7JI8LYdtC1jK',
  LISTED_DATE:   'fldfxA1GKdsj3Jnuj',
  LISTING_ENDS:  'fldQrfu734hbPZXMI',
  LISTING_LINK:  'fldLTx2vov3FbnoZ5',
  SOLD_PRICE:    'fldlFhOP5GEEDuAm1',
  SOLD_DATE:     'flddc1KDwHKfQVKMs',
  MY_CUT:        'fldPg8XIjRSDQCbEN',
  OWNER_PAYOUT:  'fldzMj67z79YLW0eR',
  PAYOUT_DUE:    'fldAsY9NzSFS2dU8X',
  INTAKE_DATE:   'fldHYpe00MGsqpS3t',
}

export const CONSIGNOR = {
  NAME:     'fldDD6PuM3754sveA',
  RATE:     'fldjwDdIjludjyCVt',
  PHONE:    'flddNXrFQ9ZcDrDZT',
  EMAIL:    'fldk6GQaJQcwQqw5E',
  METHOD:   'fldugA5VOKthcVKXR',
  HANDLE:   'fld13OvcXJ63BRQlR',
  NOTES:    'fld5i7X8r4mExUW03',
  OWED_NOW: 'fldXeSPY8GC7YbrbX',
}

export const PAYOUT = {
  TITLE:     'fld7QQWPZtLfQ6O9M',
  OWNER:     'fldlJx3KjrcCtA5DL',
  AMOUNT:    'fldykk9itt2rY6uhF',
  PAID_DATE: 'fld34krsLcpF2OtGp',
  METHOD:    'fldAEJY1xPfC2rJq3',
  NOTES:     'fldSvMlNR1l2K2prS',
}

export const PAYOUT_METHODS = ['Cash', 'Venmo', 'Zelle', 'Cash App', 'Check']

export const REQUEST = {
  NAME:      'fldwFfGDj4NEo6uDH',
  ITEM:      'flddhZ5kPaeTmGs2D',
  DIRECTION: 'fldlDX92TqZOW39Uk', // Raise, Lower
  PRICE:     'fldo6rE2DANcrV0b0',
  NOTE:      'fldIc6o7PgpIbopdp',
  STATUS:    'fldF57OfrOaIrASPV', // New, Accepted, Declined
  CREATED:   'fldXAmSqyuMSiEvC3',
}

// Status order on the Items table, so lists sort the way the work flows.
export const STATUSES = ['Intake', 'Ready to list', 'Listed', 'Pending pickup', 'Sold', 'Paid out', 'Returned', 'Donated']
export const ACTIVE_STATUSES = ['Intake', 'Ready to list', 'Listed', 'Pending pickup']

export const STATUS_BADGE = {
  'Intake':         'bg-slate-100 text-slate-700',
  'Ready to list':  'bg-blue-100 text-blue-700',
  'Listed':         'bg-cyan-100 text-cyan-700',
  'Pending pickup': 'bg-amber-100 text-amber-700',
  'Sold':           'bg-green-100 text-green-700',
  'Paid out':       'bg-emerald-100 text-emerald-800',
  'Returned':       'bg-orange-100 text-orange-700',
  'Donated':        'bg-purple-100 text-purple-700',
}

export const str = (v) => (v == null ? '' : typeof v === 'object' ? String(v.name ?? '') : String(v))
export const num = (v) => {
  if (v == null || v === '' || typeof v === 'object') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
export const arr = (v) => (Array.isArray(v) ? v : [])

export function money(v) {
  const n = num(v)
  if (n == null) return '—'
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n % 1 ? 2 : 0 })
}

/** M/D from a YYYY-MM-DD (or ISO) date, no timezone shift. */
export function shortDate(v) {
  const s = str(v)
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return ''
  return `${Number(m[2])}/${Number(m[3])}`
}

/** Whole days from today to a YYYY-MM-DD date (negative when past). */
export function daysUntil(v, now = new Date()) {
  const s = str(v)
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null
  const target = Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)))
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((target - today) / 86400000)
}

export function itemTitle(fields) {
  return str(fields[ITEM.TITLE_AI]).trim() || str(fields[ITEM.TITLE_BACKUP]).trim() || str(fields[ITEM.NAME]).trim() || 'Untitled item'
}

export function thumbUrl(fields) {
  const p = arr(fields[ITEM.PHOTOS])[0]
  return p?.thumbnails?.large?.url || p?.thumbnails?.small?.url || p?.url || ''
}

const url = (table) => `https://api.airtable.com/v0/${S2S_BASE_ID}/${table}`

async function fetchAll(table, fieldIds, extra = {}) {
  const params = new URLSearchParams()
  params.set('returnFieldsByFieldId', 'true')
  for (const id of fieldIds) params.append('fields[]', id)
  for (const [k, v] of Object.entries(extra)) params.set(k, v)
  const records = []
  let offset
  do {
    if (offset) params.set('offset', offset)
    const res = await airtableFetch(`${url(table)}?${params}`)
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json?.error?.message || json?.error || `Airtable error ${res.status}`)
    records.push(...(json.records || []))
    offset = json.offset
  } while (offset)
  return records
}

async function patch(table, recordId, fields) {
  const res = await airtableFetch(`${url(table)}/${recordId}?returnFieldsByFieldId=true`, {
    method: 'PATCH',
    body: JSON.stringify({ fields, typecast: true }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error?.message || json?.error || `Airtable error ${res.status}`)
  return json
}

/** Everything the operator page shows, in one load. */
export async function fetchOperatorData() {
  const [items, consignors, payouts, requests] = await Promise.all([
    fetchAll(TABLES.ITEMS, Object.values(ITEM)),
    fetchAll(TABLES.CONSIGNORS, Object.values(CONSIGNOR)),
    fetchAll(TABLES.PAYOUTS, Object.values(PAYOUT)),
    fetchAll(TABLES.PRICE_REQUESTS, Object.values(REQUEST)),
  ])
  return { items, consignors, payouts, requests }
}

/** Mark an item sold. Cut, owner payout and payout due are Airtable formulas. */
export function markItemSold(itemId, { price, date }) {
  return patch(TABLES.ITEMS, itemId, {
    [ITEM.STATUS]: 'Sold',
    [ITEM.SOLD_PRICE]: price,
    [ITEM.SOLD_DATE]: date,
  })
}

export function updateConsignorPayout(consignorId, { method, handle }) {
  return patch(TABLES.CONSIGNORS, consignorId, {
    [CONSIGNOR.METHOD]: method || null,
    [CONSIGNOR.HANDLE]: (handle ?? '').trim(),
  })
}

/** Accept: set the item's Asking price to the requested price, then mark the request. */
export async function acceptPriceRequest(request) {
  const itemId = arr(request.fields[REQUEST.ITEM])[0]
  const price = num(request.fields[REQUEST.PRICE])
  if (!itemId || price == null) throw new Error('This request has no item or price')
  await patch(TABLES.ITEMS, itemId, { [ITEM.ASKING]: price })
  return patch(TABLES.PRICE_REQUESTS, request.id, { [REQUEST.STATUS]: 'Accepted' })
}

export function declinePriceRequest(request) {
  return patch(TABLES.PRICE_REQUESTS, request.id, { [REQUEST.STATUS]: 'Declined' })
}

// ── Consignor side (edge function only) ─────────────────────────────────────

async function callConsignor(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke('stuff2sold-consignor', { body: { action, ...payload } })
  if (error) {
    let message = error.message || 'Request failed'
    try {
      const body = await error.context?.json?.()
      if (body?.error) message = body.error
    } catch {
      // keep error.message
    }
    throw new Error(message)
  }
  return data
}

export const fetchMyItems = () => callConsignor('me')
export const sendPriceRequest = ({ itemId, direction, price, note }) =>
  callConsignor('request_price', { itemId, direction, price, note })
