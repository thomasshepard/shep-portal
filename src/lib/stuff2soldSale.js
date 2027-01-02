// Pure helpers for the "Mark sold" and "Record payout" forms. No imports.

const pad = (n) => String(n).padStart(2, '0')

/** Local YYYY-MM-DD for `now`. */
export function localToday(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** '$1,234.567' to 1234.57, or null when it isn't a plain number. */
export function parseDollars(text) {
  const cleaned = String(text ?? '').replace(/[$,\s]/g, '')
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return null
  return Math.round(Number(cleaned) * 100) / 100
}

/** Why a YYYY-MM-DD can't be used (missing, impossible or future), or ''. */
export function dateProblem(date, label, now = new Date()) {
  const d = String(date ?? '')
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return `Pick the ${label} date`
  const [y, mo, day] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const real = new Date(y, mo - 1, day)
  if (real.getFullYear() !== y || real.getMonth() !== mo - 1 || real.getDate() !== day) return 'That date does not exist'
  if (d > localToday(now)) return `${label[0].toUpperCase()}${label.slice(1)} date cannot be in the future`
  return ''
}

/** Validate the sale form. Returns { ok, price, date } or { ok: false, error }. */
export function validateSale({ price, date } = {}, now = new Date()) {
  const n = parseDollars(price)
  if (n == null) return { ok: false, error: 'Enter the sale price as a number' }
  if (n <= 0) return { ok: false, error: 'Sale price must be more than $0' }
  if (n > 100000) return { ok: false, error: 'Sale price must be $100,000 or less' }
  const error = dateProblem(date, 'sale', now)
  return error ? { ok: false, error } : { ok: true, price: n, date: String(date) }
}

/** Starting values for the form: saved sale if any, else list price and today. */
export function saleDefaults({ soldPrice, soldDate, listPrice } = {}, now = new Date()) {
  const p = soldPrice ?? listPrice
  return {
    price: p == null || p === '' ? '' : String(p),
    date: soldDate || localToday(now),
  }
}
