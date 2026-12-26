// Pure helpers for the Tasks page (no imports, so node:test can load this file directly).

/** Local calendar date as YYYY-MM-DD (not UTC, so evenings in Central time stay on the right day). */
export function localYmd(date = new Date()) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/** Add whole days to a YYYY-MM-DD string and return YYYY-MM-DD. */
export function addDaysYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(y, m - 1, d + days)
  return localYmd(dt)
}

/** The "Next week" choice: same as the drawer's Next week preset, seven days from today. */
export function nextWeekYmd(todayYmd) {
  return addDaysYmd(todayYmd, 7)
}

/** Whole days from today to the due date (negative when late). Null when there's no date. */
export function daysUntil(dueYmd, todayYmd) {
  if (!dueYmd) return null
  const [y1, m1, d1] = todayYmd.split('-').map(Number)
  const [y2, m2, d2] = String(dueYmd).slice(0, 10).split('-').map(Number)
  if ([y2, m2, d2].some(Number.isNaN)) return null
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000)
}

/** Overdue tier by days late: 1 to 7 'recent', 8 to 30 'aging', past 30 'stale'. Null if not late. */
export function overdueTier(daysLate) {
  if (daysLate == null || daysLate < 1) return null
  if (daysLate <= 7) return 'recent'
  if (daysLate <= 30) return 'aging'
  return 'stale'
}

/** Split a list into groups of `size` (Airtable takes at most 10 records per request). */
export function chunk(list, size = 10) {
  if (!(size > 0)) throw new Error('chunk size must be positive')
  const out = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/** Catch up keyboard shortcuts. Returns the action name or null. */
export function catchUpKeyAction(key) {
  switch (String(key).toLowerCase()) {
    case 't': return 'today'
    case 'w': return 'nextWeek'
    case 's': return 'noDate'
    case 'd': return 'done'
    default:  return null
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS   = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Friendly due date: "Mon, May 11", with the year added when it isn't this year. */
export function friendlyDate(ymd, todayYmd) {
  if (!ymd) return ''
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number)
  if ([y, m, d].some(Number.isNaN)) return ''
  const wd = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  const base = `${wd}, ${MONTHS[m - 1]} ${d}`
  return todayYmd && Number(todayYmd.slice(0, 4)) === y ? base : `${base}, ${y}`
}
