// Progress page maths. Pure functions only, shared by /progress and the
// Dashboard card so the two can never disagree. No network, no React.
import { centralDay, dayLabel, shiftDate, weekdayOf, weekStart } from './centralDate.js'

export const GOALS = [
  { key: 'rentals',  label: 'Rentals' },
  { key: 'jobs',     label: 'Jobs' },
  { key: 'deals',    label: 'Deals' },
  { key: 'sparta',   label: 'Sparta flip' },
  { key: 'ventures', label: 'Ventures' },
]

// Daily work (lead and prep measures) that counts as moving a goal. Results such
// as a contract or an interview never count. "Answered within a day" is left out
// because every answer is already a reply, and past rows for it are week totals.
export const MOVES = {
  rentals:  ['reply', 'tour'],
  deals:    ['seller_conversation', 'offer', 'numbers_run'],
  jobs:     ['application', 'application_followup', 'call'],
  sparta:   ['work_item', 'call'],
  ventures: ['venture_step', 'call'],
}

// Which source each automatic measure comes from. Everything else is the Progress Log.
export const AUTO_SOURCE = { tour: 'tours', numbers_run: 'runs', application: 'applications' }

/** What a sorted call counts as for each goal. */
export const CALL_KIND = {
  rentals: 'reply', deals: 'seller_conversation', jobs: 'call', sparta: 'call', ventures: 'call', none: 'call',
}

const isCallRow = (row) => row.key.startsWith('call:')
const positive = (n) => (Number.isFinite(n) && n > 0 ? n : 0)

/**
 * Daily counts per goal and kind.
 * Taps, sorted call recordings and Claude's rows can describe the same work, so for
 * one kind, channel and day the largest of the three is used, never the sum. The same
 * goes for a tapped tour and the tour dates in the tenant list.
 * @returns {Map<string, { total: number, channels: Record<string, number>, who: Set<string> }>}
 */
export function countDays({ log = [], tours = [], runs = [], applications = [] }) {
  const groups = new Map()
  for (const row of log) {
    if (!row.date || !row.goal || !row.kind || row.goal === 'none') continue
    const id = [row.goal, row.kind, row.date, row.channel, row.who].join('|')
    const g = groups.get(id) ?? { row, tap: 0, call: 0, claude: 0 }
    g[row.source === 'claude' ? 'claude' : isCallRow(row) ? 'call' : 'tap'] += positive(row.count)
    groups.set(id, g)
  }

  const counts = new Map()
  const cell = (goal, kind, date) => {
    const id = `${goal}|${kind}|${date}`
    if (!counts.has(id)) counts.set(id, { total: 0, channels: {}, who: new Set() })
    return counts.get(id)
  }
  for (const { row, tap, call, claude } of groups.values()) {
    const n = Math.max(tap, call, claude)
    if (!n) continue
    const c = cell(row.goal, row.kind, row.date)
    c.total += n
    if (row.channel) c.channels[row.channel] = (c.channels[row.channel] ?? 0) + n
    if (row.who) c.who.add(row.who)
  }

  const perDay = (dates) => dates.reduce((m, d) => (d ? m.set(d, (m.get(d) ?? 0) + 1) : m), new Map())
  for (const [d, n] of perDay(tours)) { const c = cell('rentals', 'tour', d); c.total = Math.max(c.total, n) }
  for (const [d, n] of perDay(runs)) cell('deals', 'numbers_run', d).total += n
  for (const [d, n] of perDay(applications)) cell('jobs', 'application', d).total += n
  return counts
}

/** Total of one measure between two days, both included. */
export function sumBetween(counts, goal, kind, from, to) {
  let total = 0
  const channels = {}
  const who = new Set()
  for (let d = from; d <= to; d = shiftDate(d, 1)) {
    const c = counts.get(`${goal}|${kind}|${d}`)
    if (!c) continue
    total += c.total
    for (const [k, n] of Object.entries(c.channels)) channels[k] = (channels[k] ?? 0) + n
    c.who.forEach((w) => who.add(w))
  }
  return { total, channels, who }
}

/** Mondays of the last `n` weeks, oldest first, this week last. */
export function lastWeeks(today, n = 4) {
  const monday = weekStart(today)
  return Array.from({ length: n }, (_, i) => shiftDate(monday, -7 * (n - 1 - i)))
}

export function weeklyTotals(counts, goal, kind, weeks) {
  return weeks.map((w) => sumBetween(counts, goal, kind, w, shiftDate(w, 6)).total)
}

/** Share of renters who heard back within a day, per week. Null where nobody is on record. */
export function answeredByWeek(counts, weeks) {
  return weeks.map((w) => {
    const wrote = sumBetween(counts, 'rentals', 'renter_wrote', w, shiftDate(w, 6)).total
    const answered = sumBetween(counts, 'rentals', 'renter_answered_24h', w, shiftDate(w, 6)).total
    return wrote ? { wrote, answered, percent: Math.round((answered / wrote) * 100) } : null
  })
}

/** How much daily work a goal got on one day. */
export function movedCount(counts, goal, day) {
  return MOVES[goal].reduce((n, kind) => n + (counts.get(`${goal}|${kind}|${day}`)?.total ?? 0), 0)
}

export const anyGoalMoved = (counts, day) => GOALS.some((g) => movedCount(counts, g.key, day) > 0)

/**
 * Days in a row with at least one goal moved, ending today, or yesterday while today
 * is still empty. Sundays are family day: they never add to it and never break it.
 */
export function streak(counts, today, limit = 400) {
  let d = today
  if (weekdayOf(d) !== 0 && !anyGoalMoved(counts, d)) d = shiftDate(d, -1)
  let days = 0
  for (let i = 0; i < limit; i++, d = shiftDate(d, -1)) {
    if (weekdayOf(d) === 0) continue
    if (!anyGoalMoved(counts, d)) break
    days++
  }
  return days
}

/** The step to show for each goal, plus anything that needs a decision. */
export function stepsByGoal(steps, today) {
  const oldestFirst = [...steps].sort((a, b) => a.created.localeCompare(b.created))
  return GOALS.map((goal) => {
    const mine = oldestFirst.filter((s) => s.goal === goal.key)
    const [open = null, ...extraOpen] = mine.filter((s) => s.status === 'Open')
    return {
      goal,
      open,
      extraOpen,
      suggested: mine.filter((s) => s.status === 'Suggested'),
      doneToday: mine.filter((s) => s.status === 'Done' && centralDay(s.doneAt) === today),
    }
  })
}

/** Goals with a step finished today, out of goals that have a step. */
export function score(byGoal) {
  const withStep = byGoal.filter((g) => g.open || g.doneToday.length)
  return { done: withStep.filter((g) => g.doneToday.length).length, total: withStep.length }
}

/**
 * Houses rented on a day, from leases only (never Unit Status, which goes stale).
 * A lease counts when it isn't Closed, has started, and hasn't ended. Each house
 * counts once; if two leases overlap, the one that started last sets the rent.
 */
export function housesRented(leases, houseIds, day) {
  const current = new Map()
  for (const l of leases) {
    if (l.status === 'Closed' || !l.start || l.start > day || (l.end && l.end < day)) continue
    for (const id of l.houses) {
      if (!houseIds.includes(id)) continue
      const other = current.get(id)
      if (!other || other.start < l.start) current.set(id, l)
    }
  }
  return {
    rentedIds: houseIds.filter((id) => current.has(id)),
    emptyIds: houseIds.filter((id) => !current.has(id)),
    monthlyRent: [...current.values()].reduce((n, l) => n + (l.rent || 0), 0),
  }
}

/** Sum of { date, amount } rows in a YYYY-MM month. */
export function monthTotal(rows, month) {
  return rows.filter((r) => r.date.startsWith(month)).reduce((n, r) => n + (r.amount || 0), 0)
}

/** The recordings table can hold one call twice, so keep one per Recorded At. */
export function uniqueCalls(calls) {
  const seen = new Map()
  for (const c of calls) if (c.recordedAt && !seen.has(c.recordedAt)) seen.set(c.recordedAt, c)
  return [...seen.values()].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
}

export const callKey = (recordedAt) => `call:${recordedAt}`

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const NOUNS = {
  reply: ['reply', 'replies'], tour: ['tour'], seller_conversation: ['seller conversation'], offer: ['offer'],
  numbers_run: ['house with numbers run', 'houses with numbers run'], application: ['application'],
  application_followup: ['follow-up'], work_item: ['work item'], venture_step: ['venture step'], call: ['call'],
}
export const countLabel = (kind, n) => plural(n, ...NOUNS[kind])

/** What counted on one day, in words, in goal order. */
export function dayDetail(counts, day) {
  return GOALS.flatMap((g) => MOVES[g.key].map((kind) => {
    const n = counts.get(`${g.key}|${kind}|${day}`)?.total ?? 0
    return n ? countLabel(kind, n) : null
  })).filter(Boolean)
}

export const CHANNEL_LABEL = {
  zillow: 'Zillow', call: 'calls', text: 'texts', messenger: 'Messenger', email: 'email', other: 'other',
}

/** "4 Zillow, 3 calls, 2 texts" */
export function channelSplit(channels) {
  return Object.keys(CHANNEL_LABEL).filter((k) => channels[k]).map((k) => {
    const label = channels[k] === 1 ? CHANNEL_LABEL[k].replace(/^(call|text)s$/, '$1') : CHANNEL_LABEL[k]
    return `${channels[k]} ${label}`
  }).join(', ')
}

/**
 * One line of this week's daily work for a goal. `failed` holds the sources that
 * couldn't be read, so a failed read is never shown as a zero.
 */
export function weekLine(counts, goal, today, failed = new Set()) {
  const monday = weekStart(today)
  const parts = MOVES[goal].map((kind) => {
    const source = AUTO_SOURCE[kind] ?? 'log'
    if (failed.has(source)) return `${NOUNS[kind][1] ?? `${NOUNS[kind][0]}s`}: couldn't read`
    const n = sumBetween(counts, goal, kind, monday, today).total
    return kind === 'call' && !n ? null : countLabel(kind, n)
  }).filter(Boolean)
  return parts.join(', ')
}

/** Everything the page and the Dashboard card both show. */
export function summarize({ steps = [], log = [], tours = [], runs = [], applications = [] }, today) {
  const counts = countDays({ log, tours: tours.filter((d) => d <= today), runs, applications })
  const byGoal = stepsByGoal(steps, today)
  return { counts, byGoal, score: score(byGoal), streak: streak(counts, today), weeks: lastWeeks(today) }
}

export { dayLabel, shiftDate, weekStart, weekdayOf }
