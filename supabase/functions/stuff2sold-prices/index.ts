// stuff2sold-prices: the data layer for the no-login price approval page
// (#/s2s-prices/<link>). A consignor opens a private link, sees only their own
// items, ticks the prices they like, or types their own, and sends it back.
//
// Deploy WITHOUT jwt verification (--no-verify-jwt): the person opening the
// link is never signed in. The link itself is the credential:
//   <consignorRecordId>.<first 32 hex of HMAC-SHA256(S2S_LINK_SECRET, recordId)>
// Nothing is stored in Airtable for it. Rotating S2S_LINK_SECRET kills every
// link. Make a link with scripts/s2s-link.mjs.
//
// What it can do, and nothing else:
//   get     -> { name, items[] }  only that consignor's open items, built field
//              by field (no cut, no payouts, no other people's rows)
//   approve -> { ticks: [{ itemId, approved }] }  saves each "Prices look good"
//              tick or untick right away in "Owner approved", "Owner approved
//              at" and "Owner approval batch". Never touches "Price approved",
//              which is Thomas's own go-ahead to list.
//   submit  -> { answers: [{ itemId, approve?, ask?, low?, note? }] }
//              approve  : same as an approve tick (older page)
//              ask/low  : creates one Price Requests row (Status "New") so
//                         Thomas decides, and clears the owner's tick. The
//                         item's own prices never change.
//              title/description edits go into the same request row's note.
//   photo   -> { tag, filename, contentType, file(base64), dryRun? } for the PC photo
//              inbox job only. Needs header x-photo-secret = S2S_PHOTO_SECRET (not a
//              consignor link). Adds the file to that item's Photos (append only) and
//              returns the consignor's name. Leaves the item alone if the tag matches
//              zero or several items, or the item has anything but one owner.
//   photoList -> the same PC job, same x-photo-secret header: for each item with
//              "Photo files" filled in, its tag, that text and the names of the
//              photos it already has. Read only.
//   links   -> admin only. Needs a logged-in Shep Portal admin's Supabase JWT (checked
//              here with requireAdmin, since the function runs with --no-verify-jwt).
//              Returns each consignor with open items: name, signed link token,
//              approved / total counts, and how many change requests are waiting.
//              Signs with the same S2S_LINK_SECRET, so links match the live ones.
//              The secret never leaves the function.
// Uses the existing AIRTABLE_PAT secret. Never returns it.

import { requireAdmin, AuthError } from '../_shared/auth.ts'

const AIRTABLE_PAT = Deno.env.get('AIRTABLE_PAT') ?? ''
const LINK_SECRET = Deno.env.get('S2S_LINK_SECRET') ?? ''
const PHOTO_SECRET = Deno.env.get('S2S_PHOTO_SECRET') ?? ''
const AT_BASE = 'https://api.airtable.com/v0/appWI1eTJsaNLu5EY'

const ITEMS = 'tbl64TlJvUQwhEm2A'
const CONSIGNORS = 'tblgpgMRwaghF0uNh'
const PRICE_REQUESTS = 'tblp0kcpEGa0PU7RA'

const IF = {
  name: 'fldmi6TN4gAnOWFiI',
  photos: 'flduBUVj9LBhj9Ijg',
  tag: 'fldKF2K3BkKjZPvR7',
  owner: 'fldkJLrlZVlFqQv7X',
  status: 'fldWvczGMShD6lWIT',
  condition: 'fldQyEdpcnY2fNa87',
  titleAi: 'fldIx4Io3oM8jKoQR',
  titleBackup: 'fldpxz2uR3H2akBke',
  descAi: 'fldlzYzbYuv8DSOpp',
  descBackup: 'fldqU1vqWwssozKe6',
  listPrice: 'fldAu0Dfslb84FFwz',
  floor: 'fldGs7JI8LYdtC1jK',
  ownerOk: 'fldr3Sj4O57axOKa9',
  ownerOkAt: 'fldzqfqKjwaEDq2vH',
  ownerOkBatch: 'fldR3Wnhi23bWjzTI',
  intake: 'fldHYpe00MGsqpS3t',
  photoFiles: 'fldvFfKEABkgdxw3F',
}
const CF = { name: 'fldDD6PuM3754sveA', items: 'fldQBFq4eIqVSOdaW' }
const RF = {
  name: 'fldwFfGDj4NEo6uDH',
  item: 'flddhZ5kPaeTmGs2D',
  direction: 'fldlDX92TqZOW39Uk',
  price: 'fldo6rE2DANcrV0b0',
  note: 'fldIc6o7PgpIbopdp',
  status: 'fldF57OfrOaIrASPV',
}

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
class HttpError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

const str = (v: unknown) => (v == null ? '' : typeof v === 'object' ? String((v as any).name ?? '') : String(v))
const num = (v: unknown) => {
  if (v == null || v === '' || typeof v === 'object') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : [])

// ---- link check -----------------------------------------------------------

async function sign(recordId: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(LINK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(recordId)))
  return Array.from(mac).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

async function consignorIdFromLink(link: unknown) {
  const bad = new HttpError('This link is not valid. Ask Thomas for a new one.', 403)
  if (!LINK_SECRET || !AIRTABLE_PAT) throw new HttpError('This page is not ready yet.', 503)
  const s = String(link ?? '')
  const [id, sig, extra] = s.split('.')
  if (extra !== undefined || !id || !sig || !REC_ID.test(id) || !/^[0-9a-f]{32}$/.test(sig)) throw bad
  if (!sameText(sig, await sign(id))) throw bad
  return id
}

// ---- Airtable -------------------------------------------------------------

async function at(path: string, init: RequestInit = {}) {
  const url = path.startsWith('__CONTENT__') ? `https://content.airtable.com/v0/appWI1eTJsaNLu5EY/${path.slice(11)}` : `${AT_BASE}/${path}`
  const res = await fetch(url, {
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
    out.push(...(await fetchAll(table, fields, `OR(${chunk.map((id) => `RECORD_ID()='${id}'`).join(',')})`)))
  }
  return out
}

async function loadConsignor(id: string) {
  const rows = await fetchByIds(CONSIGNORS, [id], [CF.name, CF.items])
  if (rows.length !== 1) throw new HttpError('This link is not valid. Ask Thomas for a new one.', 403)
  return rows[0]
}

async function myOpenItems(consignor: any) {
  const items = await fetchByIds(ITEMS, arr(consignor.fields[CF.items]).map(String), Object.values(IF).filter((id) => id !== IF.photoFiles))
  return items.filter((r) => arr(r.fields[IF.owner]).includes(consignor.id) && OPEN_STATUSES.has(str(r.fields[IF.status]) || 'Intake'))
}

// AI fields come back as { state, value, isStale }, not as plain text.
const aiStr = (v: unknown) => str(v && typeof v === 'object' && 'state' in v ? (v as any).value : v).trim()

function itemDesc(f: Record<string, unknown>) {
  return aiStr(f[IF.descAi]) || str(f[IF.descBackup]).trim()
}

function itemTitle(f: Record<string, unknown>) {
  return aiStr(f[IF.titleAi]) || str(f[IF.titleBackup]).trim() || str(f[IF.name]).trim() || 'Item'
}

// ---- owner sign-off -------------------------------------------------------

// The drop-off day in Cookeville, so later batches stay apart.
const batchOf = (f: Record<string, unknown>) => {
  const d = new Date(str(f[IF.intake]))
  return Number.isNaN(d.getTime()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d)
}

// Ticking an item already ticked keeps the first time. Returns how many changed.
async function saveOwnerTicks(ticks: { item: any; approved: boolean }[]) {
  const now = new Date().toISOString()
  const records = ticks
    .filter((t) => (t.item.fields[IF.ownerOk] === true) !== t.approved)
    .map(({ item, approved }) => ({
      id: item.id,
      fields: {
        [IF.ownerOk]: approved,
        [IF.ownerOkAt]: approved ? now : null,
        [IF.ownerOkBatch]: approved ? batchOf(item.fields) : '',
      },
    }))
  for (let i = 0; i < records.length; i += 10) {
    await at(ITEMS, { method: 'PATCH', body: JSON.stringify({ records: records.slice(i, i + 10) }) })
  }
  return records.length
}

// ---- photo upload (PC job) ------------------------------------------------

const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic'])

function requirePhotoSecret(req: Request) {
  if (!PHOTO_SECRET || !AIRTABLE_PAT) throw new HttpError('Photo upload is not set up.', 503)
  if (!sameText(String(req.headers.get('x-photo-secret') ?? ''), PHOTO_SECRET)) throw new HttpError('Not allowed.', 403)
}

async function actionPhotoList(req: Request) {
  requirePhotoSecret(req)
  const rows = await fetchAll(ITEMS, [IF.tag, IF.photos, IF.photoFiles], `{Photo files} != ''`)
  return {
    items: rows.map((r) => ({
      tag: num(r.fields[IF.tag]),
      files: str(r.fields[IF.photoFiles]),
      photos: arr(r.fields[IF.photos]).map((a: any) => String(a?.filename ?? '')),
    })),
  }
}

async function actionPhoto(req: Request, body: any) {
  requirePhotoSecret(req)
  const tag = Number(body?.tag)
  const filename = String(body?.filename ?? '').replace(/[\\/]/g, '').slice(0, 120)
  const contentType = String(body?.contentType ?? '')
  const file = String(body?.file ?? '')
  if (!Number.isInteger(tag) || tag < 1 || tag > 1000000) throw new HttpError('Bad tag.', 400)
  if (!filename || !PHOTO_TYPES.has(contentType)) throw new HttpError('Bad file type.', 400)
  if (!body?.dryRun && (!file || file.length > 7_000_000)) throw new HttpError('File missing or too big.', 400)

  const p = new URLSearchParams({ returnFieldsByFieldId: 'true', filterByFormula: `{Tag #}=${tag}` })
  p.append('fields[]', IF.owner); p.append('fields[]', IF.photos); p.append('fields[]', IF.name)
  const recs = (await at(`${ITEMS}?${p}`)).records ?? []
  if (recs.length !== 1) throw new HttpError(`Tag ${tag} matches ${recs.length} items.`, 404)
  const rec = recs[0]
  const owners = arr(rec.fields[IF.owner])
  if (owners.length !== 1) throw new HttpError(`Tag ${tag} has ${owners.length} owners.`, 409)
  const owner = (await fetchByIds(CONSIGNORS, [owners[0]], [CF.name]))[0]
  const consignor = str(owner?.fields?.[CF.name]).trim()
  if (!consignor) throw new HttpError('Owner has no name.', 409)

  const size = Math.floor((file.replace(/=+$/, '').length * 3) / 4)
  const already = arr(rec.fields[IF.photos]).some((a: any) => a.filename === filename && (body?.dryRun || a.size === size))
  if (!body?.dryRun && !already) {
    await at(`__CONTENT__${rec.id}/${IF.photos}/uploadAttachment`, {
      method: 'POST',
      body: JSON.stringify({ contentType, filename, file }),
    })
  }
  console.log(`[stuff2sold-prices] photo ${filename} tag ${tag} ${body?.dryRun ? 'dry' : already ? 'already' : 'added'}`)
  return { ok: true, consignor, itemId: rec.id, item: str(rec.fields[IF.name]), already, dryRun: body?.dryRun === true }
}

// ---- admin: review links -------------------------------------------------

async function actionLinks(req: Request) {
  await requireAdmin(req)
  if (!LINK_SECRET || !AIRTABLE_PAT) throw new HttpError('This page is not ready yet.', 503)
  const [consignors, items, requests] = await Promise.all([
    fetchAll(CONSIGNORS, [CF.name]),
    fetchAll(ITEMS, [IF.owner, IF.status, IF.ownerOk]),
    fetchAll(PRICE_REQUESTS, [RF.item], `{Status} = 'New'`),
  ])
  const waiting = new Set<string>()
  for (const r of requests) for (const id of arr(r.fields[RF.item])) waiting.add(id)

  const stats = new Map<string, { total: number; approved: number; waiting: number }>()
  for (const r of items) {
    if (!OPEN_STATUSES.has(str(r.fields[IF.status]) || 'Intake')) continue
    for (const owner of arr(r.fields[IF.owner])) {
      const s = stats.get(owner) ?? { total: 0, approved: 0, waiting: 0 }
      s.total++
      if (r.fields[IF.ownerOk] === true) s.approved++
      if (waiting.has(r.id)) s.waiting++
      stats.set(owner, s)
    }
  }
  const out = []
  for (const c of consignors) {
    const s = stats.get(c.id)
    if (!s) continue
    out.push({ id: c.id, name: str(c.fields[CF.name]).trim() || 'Unnamed', link: `${c.id}.${await sign(c.id)}`, ...s })
  }
  out.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
  return { consignors: out }
}

// ---- actions --------------------------------------------------------------

async function actionGet(consignor: any) {
  const [items, requests] = await Promise.all([
    myOpenItems(consignor),
    fetchAll(PRICE_REQUESTS, [RF.item], `{Status} = 'New'`),
  ])
  const waiting = new Set<string>()
  for (const r of requests) for (const id of arr(r.fields[RF.item])) waiting.add(id)

  const out = items
    .map((r) => {
      const f = r.fields
      const photos = arr(f[IF.photos])
        .filter((p: any) => p?.url)
        .map((p: any) => ({ thumb: p.thumbnails?.large?.url || p.url, full: p.thumbnails?.full?.url || p.url }))
      return {
        id: r.id,
        title: itemTitle(f),
        description: itemDesc(f),
        condition: str(f[IF.condition]),
        ask: num(f[IF.listPrice]),
        low: num(f[IF.floor]),
        photo: photos[0]?.thumb || '',
        photos,
        approved: f[IF.ownerOk] === true,
        requestWaiting: waiting.has(r.id),
        intake: str(f[IF.intake]),
      }
    })
    .sort((a, b) => a.intake.localeCompare(b.intake))
    .map(({ intake: _i, ...rest }) => rest)

  return { name: str(consignor.fields[CF.name]).split(' ')[0] || 'there', items: out }
}

const wholeDollars = (v: unknown) => {
  const n = num(v)
  return n == null ? null : Math.round(n)
}

async function actionApprove(consignor: any, body: any) {
  const ticks = arr(body?.ticks).slice(0, 100)
  if (!ticks.length) throw new HttpError('Nothing to save.', 400)
  const mine = new Map((await myOpenItems(consignor)).map((r) => [r.id, r]))
  const wanted = new Map<string, { item: any; approved: boolean }>()
  for (const t of ticks) {
    const item = mine.get(String(t?.itemId ?? ''))
    if (item && typeof t.approved === 'boolean') wanted.set(item.id, { item, approved: t.approved })
  }
  if (!wanted.size) throw new HttpError('That item is no longer on your list. Reload the page.', 409)
  const saved = await saveOwnerTicks([...wanted.values()])
  console.log(`[stuff2sold-prices] consignor ${consignor.id}: ticks saved ${saved}`)
  return { ok: true, saved, itemIds: [...wanted.keys()] }
}

async function actionSubmit(consignor: any, body: any) {
  const answers = arr(body?.answers).slice(0, 100)
  if (!answers.length) throw new HttpError('Nothing to send yet.', 400)

  const mine = new Map((await myOpenItems(consignor)).map((r) => [r.id, r]))
  const open = await fetchAll(PRICE_REQUESTS, [RF.item], `{Status} = 'New'`)
  const waiting = new Set<string>()
  for (const r of open) for (const id of arr(r.fields[RF.item])) waiting.add(id)

  const ticks: { item: any; approved: boolean }[] = []
  let approved = 0
  const toRequest: Record<string, unknown>[] = []
  let skipped = 0

  for (const a of answers) {
    const itemId = String(a?.itemId ?? '')
    const item = mine.get(itemId)
    if (!item) { skipped++; continue }
    const ask = wholeDollars(a?.ask)
    const low = wholeDollars(a?.low)
    const note = String(a?.note ?? '').trim().slice(0, 500)
    const newTitle = String(a?.title ?? '').trim().slice(0, 150)
    const newDesc = String(a?.description ?? '').trim().slice(0, 1500)
    const titleChanged = newTitle !== '' && newTitle !== itemTitle(item.fields)
    const descChanged = newDesc !== '' && newDesc !== itemDesc(item.fields)
    const changed = ask != null || low != null || note !== '' || titleChanged || descChanged

    if (changed) {
      if ((ask != null && (ask < 0 || ask > 100000)) || (low != null && (low < 0 || low > 100000))) {
        throw new HttpError('Prices must be whole dollars between 0 and 100,000.', 400)
      }
      if (waiting.has(itemId)) { skipped++; continue }
      // A different price means the listed one is no longer signed off.
      if (ask != null || low != null) ticks.push({ item, approved: false })
      const curAsk = num(item.fields[IF.listPrice])
      const curLow = num(item.fields[IF.floor])
      const newAsk = ask ?? curAsk
      const direction = newAsk != null && curAsk != null && newAsk > curAsk ? 'Raise' : 'Lower'
      const bits = [
        ask != null ? `Asking: $${ask}` : '',
        low != null ? `Lowest: ${low > 0 ? '$' + low : 'free'}` : '',
        curAsk != null || curLow != null ? `(now ${curAsk != null ? '$' + curAsk : '?'} / ${curLow != null ? '$' + curLow : '?'})` : '',
        titleChanged ? `New title: ${newTitle}` : '',
        descChanged ? `New description: ${newDesc}` : '',
        note ? `Note: ${note}` : '',
      ].filter(Boolean)
      toRequest.push({
        fields: {
          [RF.name]: `${itemTitle(item.fields)}: from price page`.slice(0, 120),
          [RF.item]: [itemId],
          [RF.direction]: direction,
          [RF.price]: newAsk ?? curAsk ?? 0,
          [RF.note]: bits.join('\n').slice(0, 4000),
          [RF.status]: 'New',
        },
      })
    } else if (a?.approve === true) {
      if (item.fields[IF.ownerOk] !== true) { ticks.push({ item, approved: true }); approved++ }
    }
  }

  for (let i = 0; i < toRequest.length; i += 10) {
    await at(PRICE_REQUESTS, { method: 'POST', body: JSON.stringify({ typecast: true, records: toRequest.slice(i, i + 10) }) })
  }
  await saveOwnerTicks(ticks)
  console.log(`[stuff2sold-prices] consignor ${consignor.id}: approved ${approved}, requests ${toRequest.length}, skipped ${skipped}`)
  return { ok: true, approved, changes: toRequest.length, skipped }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    const body = await req.json().catch(() => ({}))
    if (body?.action === 'photo') return json(await actionPhoto(req, body))
    if (body?.action === 'photoList') return json(await actionPhotoList(req))
    if (body?.action === 'links') return json(await actionLinks(req))
    const consignor = await loadConsignor(await consignorIdFromLink(body?.link))
    if (body?.action === 'get') return json(await actionGet(consignor))
    if (body?.action === 'approve') return json(await actionApprove(consignor, body))
    if (body?.action === 'submit') return json(await actionSubmit(consignor, body))
    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    if (err instanceof AuthError) return json({ error: err.message }, err.status)
    if (err instanceof HttpError) return json({ error: err.message }, err.status)
    console.error('[stuff2sold-prices] error:', err)
    return json({ error: 'Something went wrong. Try again in a minute.' }, 500)
  }
})
