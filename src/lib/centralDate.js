// Central-time date helpers. No imports, so node:test can load this file directly.
// Never use toISOString() for "today": evenings in Central are already tomorrow in UTC.

/** Today's date in America/Chicago as YYYY-MM-DD. */
export function centralToday(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

/** A YYYY-MM-DD date moved by `days`. */
export function shiftDate(ymd, days) {
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The Central day an ISO timestamp falls on, or '' when it isn't a date. */
export function centralDay(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : centralToday(d)
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(ymd) {
  return new Date(`${ymd}T12:00:00Z`).getUTCDay()
}

/** The Monday of the week a day is in. */
export function weekStart(ymd) {
  return shiftDate(ymd, -((weekdayOf(ymd) + 6) % 7))
}

/** "Thu, Dec 24" style label for a YYYY-MM-DD day. */
export function dayLabel(ymd, options = { weekday: 'short', month: 'short', day: 'numeric' }) {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })
}

/** Minutes since midnight in Central time. */
export function centralMinutes(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(date)
  const part = (type) => Number(parts.find((p) => p.type === type).value)
  return part('hour') * 60 + part('minute')
}

/** One moment as the Progress page needs it: the instant, the Central day and the Central minute. */
export function clockAt(ms) {
  const date = new Date(ms)
  return { ms, today: centralToday(date), minutes: centralMinutes(date) }
}

/** The day after, skipping Sunday (family day): Saturday leads to Monday. */
export function nextWorkday(ymd) {
  const next = shiftDate(ymd, 1)
  return weekdayOf(next) === 0 ? shiftDate(next, 1) : next
}
