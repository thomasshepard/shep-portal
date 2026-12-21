/**
 * Shared FRED helper. Uses the official API when FRED_API_KEY is set, otherwise the public CSV.
 * The key is never logged: URLs in errors have api_key redacted.
 *
 * Returns null only when the series does not exist (HTTP 404 or 400).
 * Any other failure retries 3 times with backoff, then throws with the series id and status.
 */
const FRED = id => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`
const FRED_API = (id, startYm, key) =>
  `https://api.stlouisfed.org/fred/series/observations?series_id=${encodeURIComponent(id)}&api_key=${encodeURIComponent(key)}&file_type=json&observation_start=${startYm}-01`
const redact = s => String(s ?? '').replace(/api_key=[^&\s"')]*/gi, 'api_key=REDACTED')
const MAX_RETRIES = 3
const TIMEOUT_MS = 30000
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Fetch a FRED CSV and return Map<'YYYY-MM', average>; null only on HTTP 404/400. */
export async function monthlySeries(id, startYm) {
  const key = process.env.FRED_API_KEY?.trim()
  const url = key ? FRED_API(id, startYm, key) : `${FRED(id)}&cosd=${startYm}-01`
  let lastErr
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) await sleep(1000 * 2 ** (attempt - 1))
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (res.status === 404 || res.status === 400) {
        // With a key, 400 can mean a bad key: only a missing series counts as null.
        if (key) {
          const body = await res.text().catch(() => '')
          if (/api[_ ]key/i.test(body) || !/series/i.test(body)) {
            throw new Error(`FRED ${id}: HTTP ${res.status} (check FRED_API_KEY)`)
          }
        }
        return null
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {})
        lastErr = new Error(`FRED ${id}: HTTP ${res.status}`)
        continue
      }
      const text = await res.text()
      let rows
      if (key) {
        let json
        try { json = JSON.parse(text) } catch { json = null }
        if (!json || !Array.isArray(json.observations)) {
          lastErr = new Error(`FRED ${id}: HTTP ${res.status} non-JSON response`)
          continue
        }
        rows = json.observations.map(o => [o.date, o.value])
      } else {
        const lines = text.trim().split(/\r?\n/)
        if (!lines[0] || !/^observation_date,/i.test(lines[0])) {
          lastErr = new Error(`FRED ${id}: HTTP ${res.status} non-CSV response`)
          continue
        }
        rows = lines.slice(1).map(l => l.split(','))
      }
      const sums = new Map()
      for (const [date, raw] of rows) {
        const v = Number(raw)
        if (!date || raw === '' || raw === '.' || !Number.isFinite(v)) continue
        const ym = date.slice(0, 7)
        const s = sums.get(ym) || { sum: 0, n: 0 }
        s.sum += v
        s.n += 1
        sums.set(ym, s)
      }
      const out = new Map()
      for (const [ym, s] of sums) out.set(ym, s.sum / s.n)
      return out.size ? out : null
    } catch (err) {
      lastErr = new Error(`FRED ${id}: ${err?.name || 'Error'} - ${redact(err?.message || err)}`)
    }
  }
  throw lastErr
}
