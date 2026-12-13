// stuff2sold-consignor — the whole data layer for the Stuff2Sold owner view
// (/my-items). A consignor signs in to Shep Portal and sees only their own
// items and payouts; they can ask for a higher or lower price.
//
// This is the only thing that holds the Airtable token for consignor
// requests. Every response is built field by field; never spread a raw
// Airtable record into a response (floor prices of other people, your cut,
// notes and so on stay out).
//
// Auth: deployed WITH jwt verification. The caller must have
// profiles.stuff2sold_consignor = true, a confirmed email, and exactly one
// Consignors row whose Email matches that address (case ignored).
//
// Body: { action, ...payload }
//   me             -> { name, owedNow, paidTotal, items[], payouts[] }
//   request_price  -> { itemId, direction: 'Raise'|'Lower', price, note? }
//                     creates one Price Requests row with Status "New".
//                     Never changes the item itself.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { requireUser, AuthError } from '../_shared/auth.ts'

const AIRTABLE_PAT = Deno.env.get('AIRTABLE_PAT') ?? ''
const S2S_BASE_ID = 'appWI1eTJsaNLu5EY'
const AT_BASE = `https://api.airtable.com/v0/${S2S_BASE_ID}`

const ITEMS = 'tbl64TlJvUQwhEm2A'
const CONSIGNORS = 'tblgpgMRwaghF0uNh'
const PAYOUTS = 'tblQ6wxC5J7J4IjhQ'
const PRICE_REQUESTS = 'tblp0kcpEGa0PU7RA'

const IF = {
  name: 'fldmi6TN4gAnOWFiI',
  photos: 'flduBUVj9LBhj9Ijg',
  owner: 'fldkJLrlZVlFqQv7X',
  status: 'fldWvczGMShD6lWIT',
  titleAi: 'fldIx4Io3oM8jKoQR',
  titleBackup: 'fldpxz2uR3H2akBke',
  listPrice: 'fldAu0Dfslb84FFwz',
  listingLink: 'fldLTx2vov3FbnoZ5',
  soldPrice: 'fldlFhOP5GEEDuAm1',
  soldDate: 'flddc1KDwHKfQVKMs',
  ownerPayout: 'fldzMj67z79YLW0eR',
  intake: 'fldHYpe00MGsqpS3t',
}
const CF = {
  name: 'fldDD6PuM3754sveA',
  email: 'fldk6GQaJQcwQqw5E',
  items: 'fldQBFq4eIqVSOdaW',
  payouts: 'fldGgH5yMMfDRivZb',
  owedNow: 'fldXeSPY8GC7YbrbX',
}
const PF = { amount: 'fldykk9itt2rY6uhF', paidDate: 'fld34krsLcpF2OtGp', method: 'fldAEJY1xPfC2rJq3' }
const RF = {
  name: 'fldwFfGDj4NEo6uDH',
  item: 'flddhZ5kPaeTmGs2D',
  direction: 'fldlDX92TqZOW39Uk',
  price: 'fldo6rE2DANcrV0b0',
  note: 'fldIc6o7PgpIbopdp',
  status: 'fldF57OfrOaIrASPV',
}

// Statuses where a price change still means something.
const OPEN_STATUSES = new Set(['Intake', 'Ready to list', 'Listed', 'Pending pickup'])
const REC_ID = /^rec[A-Za-z0-9]{14}$/

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
}

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const str = (v: unknown) => (v == null ? '' : typeof v === 'object' ? String((v as any).name ?? '') : String(v))
const num = (v: unknown) => {
  if (v == null || v === '' || typeof v === 'object') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : [])

async function at(path: string, init: RequestInit = {}) {
  const res = await fetch(`${AT_BASE}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${AIRTABLE_PAT}`, 'Content-Type': 'application/json' },
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error?.message || data?.error?.type || `Airtable ${res.status}`)
  return data
}

async function fetchAll(table: string, fields: string[], formula?: string) {
  const out: any[] = []
  let offset: string | undefined
  do {
    const p = new URLSearchParams({ returnFieldsByFieldId: 'true' })
    for (const f of fields) p.append('fields[]', f)
    if (formula) p.set('filterByFormula', formula)
    if (offset) p.set('offset', offset)
    const d = await at(`${table}?${p}`)
    out.push(...(d.records ?? []))
    offset = d.offset
  } while (offset)
  return out
}

async function fetchByIds(table: string, ids: string[], fields: string[]) {
  const clean = ids.filter((id) => REC_ID.test(id))
  const out: any[] = []
  for (let i = 0; i < clean.length; i += 50) {
    const chunk = clean.slice(i, i + 50)
    const formula = `OR(${chunk.map((id) => `RECORD_ID()='${id}'`).join(',')})`
    out.push(...(await fetchAll(table, fields, formula)))
  }
  return out
}

// The signed-in consignor's Consignors row, or a reason they get nothing.
async function getConsignor(req: Request) {
  const { user } = await requireUser(req)
  const { data: profile } = await sb.from('profiles').select('stuff2sold_consignor').eq('id', user.id).single()
  if (!profile?.stuff2sold_consignor) throw new AuthError('This account is not set up for Stuff2Sold', 403)
  const email = (user.email ?? '').trim().toLowerCase()
  if (!email || !user.email_confirmed_at) throw new AuthError('Confirm your email first', 403)
  // Email addresses never hold a single quote here; refuse rather than escape.
  if (/['\\]/.test(email)) throw new AuthError('This account is not set up for Stuff2Sold', 403)

  const rows = await fetchAll(CONSIGNORS, Object.values(CF), `LOWER(TRIM({Email})) = '${email}'`)
  if (rows.length !== 1) {
    console.warn(`[stuff2sold-consignor] ${email} matched ${rows.length} consignor rows`)
    throw new AuthError('We could not find your Stuff2Sold record. Ask Thomas to check your email on file.', 403)
  }
  return rows[0]
}

function itemTitle(f: Record<string, unknown>) {
  return str(f[IF.titleAi]).trim() || str(f[IF.titleBackup]).trim() || str(f[IF.name]).trim() || 'Item'
}

async function myItems(consignor: any) {
  const items = await fetchByIds(ITEMS, arr(consignor.fields[CF.items]).map(String), Object.values(IF))
  // Belt and braces: only rows whose Owner link really is this consignor.
  return items.filter((r) => arr(r.fields[IF.owner]).includes(consignor.id))
}

async function actionMe(consignor: any) {
  const [items, payouts, requests] = await Promise.all([
    myItems(consignor),
    fetchByIds(PAYOUTS, arr(consignor.fields[CF.payouts]).map(String), Object.values(PF)),
    fetchAll(PRICE_REQUESTS, [RF.item, RF.direction, RF.price, RF.status], `{Status} = 'New'`),
  ])
  const pending = new Map<string, { direction: string; price: number | null }>()
  for (const r of requests) {
    const itemId = arr(r.fields[RF.item])[0]
    if (itemId) pending.set(itemId, { direction: str(r.fields[RF.direction]), price: num(r.fields[RF.price]) })
  }

  const outItems = items
    .map((r) => {
      const f = r.fields
      const photo = arr(f[IF.photos])[0]
      return {
        id: r.id,
        title: itemTitle(f),
        status: str(f[IF.status]) || 'Intake',
        price: num(f[IF.listPrice]),
        soldPrice: num(f[IF.soldPrice]),
        soldDate: str(f[IF.soldDate]) || null,
        payout: num(f[IF.ownerPayout]),
        photo: photo?.thumbnails?.large?.url || photo?.url || '',
        listingLink: str(f[IF.listingLink]) || '',
        intake: str(f[IF.intake]),
        pendingRequest: pending.get(r.id) ?? null,
      }
    })
    .sort((a, b) => b.intake.localeCompare(a.intake))
    .map(({ intake: _intake, ...rest }) => rest)

  const outPayouts = payouts
    .map((p) => ({
      id: p.id,
      amount: num(p.fields[PF.amount]),
      paidDate: str(p.fields[PF.paidDate]) || null,
      method: str(p.fields[PF.method]),
    }))
    .sort((a, b) => String(b.paidDate ?? '').localeCompare(String(a.paidDate ?? '')))

  return {
    name: str(consignor.fields[CF.name]).split(' ')[0] || 'there',
    owedNow: num(consignor.fields[CF.owedNow]) ?? 0,
    paidTotal: outPayouts.reduce((s, p) => s + (p.amount ?? 0), 0),
    items: outItems,
    payouts: outPayouts,
  }
}

async function actionRequestPrice(consignor: any, body: any) {
  const itemId = String(body?.itemId ?? '')
  const direction = body?.direction === 'Raise' ? 'Raise' : body?.direction === 'Lower' ? 'Lower' : ''
  const price = Math.round(Number(body?.price))
  const note = String(body?.note ?? '').trim().slice(0, 500)

  if (!REC_ID.test(itemId)) return json({ error: 'Pick an item' }, 400)
  if (!direction) return json({ error: 'Choose raise or lower' }, 400)
  if (!Number.isFinite(price) || price < 1 || price > 100000) return json({ error: 'Enter a price in whole dollars' }, 400)

  const item = (await myItems(consignor)).find((r) => r.id === itemId)
  if (!item) return json({ error: 'That item is not one of yours' }, 403)
  const status = str(item.fields[IF.status]) || 'Intake'
  if (!OPEN_STATUSES.has(status)) return json({ error: 'This item is no longer for sale' }, 400)

  const open = await fetchAll(PRICE_REQUESTS, [RF.item], `{Status} = 'New'`)
  if (open.some((r) => arr(r.fields[RF.item]).includes(itemId))) {
    return json({ error: 'You already have a request waiting on this item' }, 409)
  }

  const created = await at(PRICE_REQUESTS, {
    method: 'POST',
    body: JSON.stringify({
      typecast: true,
      fields: {
        [RF.name]: `${itemTitle(item.fields)}: ${direction.toLowerCase()} to $${price}`.slice(0, 120),
        [RF.item]: [itemId],
        [RF.direction]: direction,
        [RF.price]: price,
        [RF.note]: note,
        [RF.status]: 'New',
      },
    }),
  })
  console.log(`[stuff2sold-consignor] request ${created?.id} for ${itemId} by consignor ${consignor.id}`)
  return json({ ok: true })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  try {
    const consignor = await getConsignor(req)
    const body = await req.json().catch(() => ({}))
    if (body?.action === 'me') return json(await actionMe(consignor))
    if (body?.action === 'request_price') return await actionRequestPrice(consignor, body)
    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status)
    console.error('[stuff2sold-consignor] error:', err)
    return json({ error: 'Something went wrong. Try again in a minute.' }, 500)
  }
})
