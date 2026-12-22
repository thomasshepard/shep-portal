// Pure helpers for the "Mark sold" form. No imports.

const pad = (n) => String(n).padStart(2, '0')

/** Local YYYY-MM-DD for `now`. */
export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Validate the sale form. Returns { ok, price, date } or { ok: false, error }. */
export function validateSale({ price, date } = {}, now = new Date()) {
  const cleaned = String(price ?? '').replace(/[$,\s]/g, '')
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return { ok: false, error: 'Enter the sale price as a number' }
  const n = Math.round(Number(cleaned) * 100) / 100
  if (!Number.isFinite(n) || n <= 0) return { ok: false, error: 'Sale price must be more than $0' }
  if (n > 100000) return { ok: false, error: 'Sale price must be $100,000 or less' }

  const d = String(date ?? '')
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return { ok: false, error: 'Pick the sale date' }
  const [y, mo, day] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const real = new Date(y, mo - 1, day)
  if (real.getFullYear() !== y || real.getMonth() !== mo - 1 || real.getDate() !== day) {
    return { ok: false, error: 'That date does not exist' }
  }
  if (d > localToday(now)) return { ok: false, error: 'Sale date cannot be in the future' }
  return { ok: true, price: n, date: d }
}

/** Starting values for the form: saved sale if any, else list price and today. */
export function saleDefaults({ soldPrice, soldDate, listPrice } = {}, now = new Date()) {
  const p = soldPrice ?? listPrice
  return {
    price: p == null || p === '' ? '' : String(p),
    date: soldDate || localToday(now),
  }
}
