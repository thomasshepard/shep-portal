/**
 * Shared FRED public CSV helper (no API key needed).
 *
 * Returns null only when the series does not exist (HTTP 404 or 400).
 * Any other failure retries 3 times with backoff, then throws with the series id and status.
 */
const FRED = id => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`
const MAX_RETRIES = 3
const TIMEOUT_MS = 30000
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Fetch a FRED CSV and return Map<'YYYY-MM', average>; null only on HTTP 404/400. */
export async function monthlySeries(id, startYm) {
  const url = `${FRED(id)}&cosd=${startYm}-01`
  let lastErr
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) await sleep(1000 * 2 ** (attempt - 1))
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (res.status === 404 || res.status === 400) return null
      if (!res.ok) {
        await res.body?.cancel().catch(() => {})
        lastErr = new Error(`FRED ${id}: HTTP ${res.status}`)
        continue
      }
      const text = await res.text()
      const lines = text.trim().split(/\r?\n/)
      if (!lines[0] || !/^observation_date,/i.test(lines[0])) {
        lastErr = new Error(`FRED ${id}: HTTP ${res.status} non-CSV response`)
        continue
      }
      const sums = new Map()
      for (const line of lines.slice(1)) {
        const [date, raw] = line.split(',')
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
      lastErr = new Error(`FRED ${id}: ${err?.name || 'Error'} - ${err?.message || err}`, { cause: err })
    }
  }
  throw lastErr
}
