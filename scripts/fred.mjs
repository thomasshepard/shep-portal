/**
 * Shared FRED helper (official API; needs a free key in the FRED_API_KEY env var).
 * The public CSV download is blocked (HTTP 403) for scripts and GitHub runners.
 *
 * Returns null only when FRED says the series does not exist (HTTP 400/404 with a
 * "does not exist" message). Anything else (bad key, 429, 5xx, timeout, bad body)
 * retries 3 times with backoff, then throws with the series id and status. The key is never put in an error.
 */
const API = 'https://api.stlouisfed.org/fred/series/observations'
const MAX_RETRIES = 3
const TIMEOUT_MS = 30000
const sleep = ms => new Promise(r => setTimeout(r, ms))

/** Fetch a series and return Map<'YYYY-MM', average>; null only if the series does not exist. */
export async function monthlySeries(id, startYm) {
  const key = process.env.FRED_API_KEY
  if (!key) throw new Error('FRED_API_KEY is not set (free key: https://fredaccount.stlouisfed.org/apikey)')
  const url = `${API}?series_id=${encodeURIComponent(id)}&api_key=${key}&file_type=json&observation_start=${startYm}-01`
  let lastErr
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) await sleep(1000 * 2 ** (attempt - 1))
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      const text = await res.text()
      let body = null
      try { body = JSON.parse(text) } catch { /* not JSON */ }
      if ((res.status === 400 || res.status === 404) && /does not exist/i.test(body?.error_message || '')) return null
      if (!res.ok || !Array.isArray(body?.observations)) {
        const hint = res.status === 400 ? ` ${String(body?.error_message || '').replace(key, '***').slice(0, 120)}` : ''
        lastErr = new Error(`FRED ${id}: HTTP ${res.status}${hint}`)
        if (res.status === 400) break // bad key or request: retrying will not help
        continue
      }
      const sums = new Map()
      for (const { date, value } of body.observations) {
        const v = Number(value)
        if (!date || value === '.' || !Number.isFinite(v)) continue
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
      lastErr = new Error(`FRED ${id}: ${err?.name || 'Error'} - ${String(err?.message || err).replace(key, '***')}`)
    }
  }
  throw lastErr
}
