// Stuff2Sold table and field IDs, field readers and Airtable calls. Nothing here
// imports a package, so the tests can load it on plain Node. Pages import all of
// it through stuff2sold.js.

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
  PAYOUTS:       'fldcxf2yjSolPgZvF', // link: the payout that covered this item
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

// The operator's own row in Consignors. He lists his own things too, and nobody is
// owed for those. Nothing else in Airtable marks the row, and guessing from a name or
// blank fields could hide a real seller's money. If the row is ever replaced, his
// items show as owed again until this is updated.
export const OWN_CONSIGNOR_ID = 'recSAWGIygnTAN7g7'

export const PAYOUT = {
  TITLE:     'fld7QQWPZtLfQ6O9M',
  OWNER:     'fldlJx3KjrcCtA5DL',
  ITEMS:     'fldfeCHq0HHIvaN5T',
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
const BATCH = 10 // Airtable's limit per write

/** Airtable calls for this base. `airtableFetch` is passed in so tests can fake it. */
export function createApi(airtableFetch) {
  async function send(path, options) {
    const res = await airtableFetch(path, options)
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json?.error?.message || json?.error || `Airtable error ${res.status}`)
    return json
  }

  return {
    async fetchAll(table, fieldIds) {
      const params = new URLSearchParams()
      params.set('returnFieldsByFieldId', 'true')
      for (const id of fieldIds) params.append('fields[]', id)
      const records = []
      let offset
      do {
        if (offset) params.set('offset', offset)
        const json = await send(`${url(table)}?${params}`)
        records.push(...(json.records || []))
        offset = json.offset
      } while (offset)
      return records
    },

    patch(table, recordId, fields) {
      return send(`${url(table)}/${recordId}?returnFieldsByFieldId=true`, {
        method: 'PATCH',
        body: JSON.stringify({ fields, typecast: true }),
      })
    },

    create(table, fields) {
      return send(url(table), { method: 'POST', body: JSON.stringify({ fields, typecast: true }) })
    },

    /** Same change on many records. Each batch of 10 saves whole or not at all. */
    async patchMany(table, recordIds, fields) {
      for (let i = 0; i < recordIds.length; i += BATCH) {
        const records = recordIds.slice(i, i + BATCH).map(id => ({ id, fields }))
        await send(url(table), { method: 'PATCH', body: JSON.stringify({ records, typecast: true }) })
      }
    },
  }
}
