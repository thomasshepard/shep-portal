// stuff2sold-payout: saves the public, no-login payout form (#/s2s-payout) to
// the Stuff2Sold Consignors table. Deploy with --no-verify-jwt.
//
// Anyone can call this, so it can never redirect someone's money:
//   - no matching email or phone  -> new Consignors row (Stage "New lead")
//   - exactly one row, email AND phone both match, and it has no payout method
//     or handle yet               -> fills those two fields
//   - any other match             -> payout fields untouched; what was sent is
//                                    added to Notes for Thomas to confirm
// It never returns anything about existing rows.
//
// Spam guard: honeypot, minimum fill time, per-IP limit (per instance) and a
// daily cap on form writes counted in Airtable. Uses the AIRTABLE_PAT secret.

import { checkForm, phoneKey } from './validate.mjs'

const AIRTABLE_PAT = Deno.env.get('AIRTABLE_PAT') ?? ''
const URL_CONSIGNORS = 'https://api.airtable.com/v0/appWI1eTJsaNLu5EY/tblgpgMRwaghF0uNh'
const CF = {
  name: 'fldDD6PuM3754sveA',
  phone: 'flddNXrFQ9ZcDrDZT',
  email: 'fldk6GQaJQcwQqw5E',
  method: 'fldugA5VOKthcVKXR',
  handle: 'fld13OvcXJ63BRQlR',
  notes: 'fld5i7X8r4mExUW03',
  stage: 'fld7rinrFO0ibn9lg',
}
const MARK = 'Payout form'
const DAILY_CAP = 25

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const hits = new Map<string, number[]>()
function tooMany(ip: string) {
  const now = Date.now()
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 3_600_000)
  recent.push(now)
  hits.set(ip, recent)
  if (hits.size > 5000) hits.clear()
  return recent.length > 6
}

async function at(path: string, init: RequestInit = {}) {
  const res = await fetch(`${URL_CONSIGNORS}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${AIRTABLE_PAT}`, 'Content-Type': 'application/json' },
  })
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error?.message || data?.error?.type || `Airtable ${res.status}`)
  return data
}

async function allConsignors() {
  const out: any[] = []
  let offset: string | undefined
  do {
    const p = new URLSearchParams({ returnFieldsByFieldId: 'true' })
    for (const f of Object.values(CF)) p.append('fields[]', f)
    if (offset) p.set('offset', offset)
    const d = await at(`?${p}`)
    out.push(...(d.records ?? []))
    offset = d.offset
  } while (offset)
  return out
}

// Each write leaves a "Payout form <ISO time>" line in Notes; count the last day's.
function writesToday(rows: any[]) {
  const since = Date.now() - 86_400_000
  let n = 0
  for (const r of rows) {
    for (const m of String(r.fields[CF.notes] ?? '').matchAll(/^Payout form (\S+Z)/gm)) {
      if (Date.parse(m[1]) > since) n++
    }
  }
  return n
}

async function save(v: any) {
  const rows = await allConsignors()
  if (writesToday(rows) >= DAILY_CAP) return false

  const byEmail = (r: any) => String(r.fields[CF.email] ?? '').trim().toLowerCase() === v.email
  const byPhone = (r: any) => phoneKey(r.fields[CF.phone]) === phoneKey(v.phone)
  const matches = rows.filter((r) => byEmail(r) || byPhone(r))
  const stamp = `${MARK} ${new Date().toISOString()}`
  const theirNote = v.notes ? ` Note: ${v.notes.replace(/\s+/g, ' ')}` : ''
  const sent = `${v.method}${v.handle ? ` ${v.handle}` : ''}`
  const append = (r: any, line: string) => [String(r.fields[CF.notes] ?? '').trim(), line].filter(Boolean).join('\n').slice(-5000)

  if (matches.length === 0) {
    await at('', {
      method: 'POST',
      body: JSON.stringify({
        typecast: true,
        fields: {
          [CF.name]: v.name, [CF.phone]: v.phone, [CF.email]: v.email, [CF.method]: v.method,
          [CF.handle]: v.handle, [CF.stage]: 'New lead', [CF.notes]: `${stamp}: new.${theirNote}`,
        },
      }),
    })
    return true
  }

  const r = matches[0]
  const fill = matches.length === 1 && byEmail(r) && byPhone(r) && !r.fields[CF.method] && !r.fields[CF.handle]
  const fields: Record<string, unknown> = fill
    ? { [CF.method]: v.method, [CF.handle]: v.handle, [CF.notes]: append(r, `${stamp}: set ${sent}.${theirNote}`) }
    : { [CF.notes]: append(r, `${stamp}: NOT APPLIED, confirm with them first. Name "${v.name}", phone ${v.phone}, email ${v.email}, pay by ${sent}.${theirNote}`) }
  await at(`/${r.id}`, { method: 'PATCH', body: JSON.stringify({ typecast: true, fields }) })
  return true
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)
  try {
    if (!AIRTABLE_PAT) return json({ error: 'This form is not ready yet.' }, 503)
    const raw = await req.text()
    if (raw.length > 4000) return json({ error: 'That is too long.' }, 413)
    let body: unknown = null
    try { body = JSON.parse(raw) } catch { return json({ error: 'Bad request' }, 400) }

    const checked = checkForm(body)
    if (checked.spam) return json({ ok: true })
    if (checked.error) return json({ error: checked.error }, 400)

    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown'
    if (tooMany(ip) || !(await save(checked.value))) return json({ error: 'Too many tries. Please try again tomorrow.' }, 429)
    return json({ ok: true })
  } catch (err) {
    console.error('[stuff2sold-payout] error:', err)
    return json({ error: 'Something went wrong. Try again in a minute.' }, 500)
  }
})
