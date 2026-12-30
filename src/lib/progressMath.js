// Progress page maths. Pure functions only, shared by /progress and the
// Dashboard card so the two can never disagree. No network, no React.
import { centralDay, dayLabel, nextWorkday, shiftDate, weekdayOf, weekStart } from './centralDate.js'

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
  rentals:  ['reply', 'tour', 'step'],
  deals:    ['seller_conversation', 'offer', 'numbers_run', 'step'],
  jobs:     ['application', 'application_followup', 'call', 'step'],
  sparta:   ['work_item', 'call', 'step'],
  ventures: ['venture_step', 'call', 'step'],
}

// The one count that leads each goal's week. `target` is the fixed name a weekly
// target is saved under in the Measure field of Progress Goals.
export const MAIN = {
  rentals:  { kind: 'reply', target: 'Renter replies' },
  jobs:     { kind: 'application', target: 'Applications' },
  deals:    { kind: 'seller_conversation', target: 'Seller talks' },
  sparta:   { kind: 'work_item', target: 'Sparta work items' },
  ventures: { kind: 'venture_step', target: 'Venture steps' },
}

// Which source each automatic measure comes from. Everything else is the Progress Log.
// `step` is a finished next step.
export const AUTO_SOURCE = { step: 'steps', tour: 'tours', numbers_run: 'runs', application: 'applications' }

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
 * Finished steps get a count of their own, `step`, and are never added to another one.
 * @returns {Map<string, { total: number, channels: Record<string, number>, who: Set<string> }>}
 */
export function countDays({ steps = [], log = [], tours = [], runs = [], applications = [] }) {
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
  for (const s of steps) {
    const day = s.status === 'Done' ? centralDay(s.doneAt) : ''
    if (day && s.goal) cell(s.goal, 'step', day).total += 1
  }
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

/**
 * How much daily work a goal got on one day. A finished step often is that work ("send
 * the replies"), so the larger of the two is used, never the sum.
 */
export function movedCount(counts, goal, day) {
  const of = (kind) => counts.get(`${goal}|${kind}|${day}`)?.total ?? 0
  const work = MOVES[goal].filter((kind) => kind !== 'step').reduce((n, kind) => n + of(kind), 0)
  return Math.max(work, of('step'))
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

/** Minutes since midnight for "9:00 AM", "9am" or "14:30". Null when blank or unreadable, which means any time. */
export function bestTimeMinutes(text) {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m\.?)?$/i.exec(String(text ?? '').trim())
  if (!m) return null
  const [hour, minute, half] = [Number(m[1]), Number(m[2] ?? 0), m[3]?.toLowerCase()]
  if (minute > 59) return null
  if (!half) return m[2] && hour < 24 ? hour * 60 + minute : null
  return hour >= 1 && hour <= 12 ? ((hour % 12) + (half === 'p' ? 12 : 0)) * 60 + minute : null
}

/** The address when it is a normal web link, otherwise ''. Nothing else may be opened. */
export function webLink(raw) {
  try {
    const u = new URL(String(raw ?? '').trim())
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''
  } catch {
    return ''
  }
}

export const isLate = (step, today) => Boolean(step.when) && step.when < today

// When a goal has more than one open step, the one Thomas set wins, then the earliest
// date, then the oldest. The others are kept as extras, never hidden.
const byChoice = (a, b) => (b.createdBy === 'thomas') - (a.createdBy === 'thomas')
  || (a.when || '9999').localeCompare(b.when || '9999')
  || a.created.localeCompare(b.created)

/** Each goal's steps, sorted into today, later, suggested and finished today. */
export function stepsByGoal(steps, today) {
  return GOALS.map((goal) => {
    const mine = steps.filter((s) => s.goal === goal.key).sort(byChoice)
    const [open = null, ...extraOpen] = mine.filter((s) => s.status === 'Open' && (!s.when || s.when <= today))
    return {
      goal,
      open,
      extraOpen,
      later: mine.find((s) => s.status === 'Open' && s.when > today) ?? null,
      suggested: mine.filter((s) => s.status === 'Suggested').sort((a, b) => b.created.localeCompare(a.created))[0] ?? null,
      doneToday: mine.filter((s) => s.status === 'Done' && centralDay(s.doneAt) === today),
    }
  })
}

/**
 * Today's steps in the order to do them. The step picked with "Do this first" leads,
 * then steps whose best time has come, then late ones, then goal order. A step whose
 * best time is still ahead never leads by itself, so `lead` can be null.
 */
export function planDay(byGoal, { today, minutes }, { first = null, ask = null } = {}) {
  const waits = (step) => step.id !== first && (bestTimeMinutes(step.bestTime) ?? 0) > minutes
  const rank = (e) => [e.open.id !== first, waits(e.open), !isLate(e.open, today)]
  const queue = byGoal.filter((e) => e.open).sort((a, b) => {
    const [x, y] = [rank(a), rank(b)]
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
  })
  const lead = queue.length && !waits(queue[0].open) ? queue[0] : null
  const idle = byGoal.filter((e) => !e.open)
  return {
    lead,
    rest: lead ? queue.slice(1) : queue,
    // "What's next?" shows only while its goal is finished and has nothing lined up.
    ask: idle.find((e) => e.goal.key === ask && e.doneToday.length && !e.later) ?? null,
    empty: idle.filter((e) => !e.doneToday.length && !e.later),
    moved: idle.filter((e) => !e.doneToday.length && e.later),
    finished: byGoal.filter((e) => e.doneToday.length),
  }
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
  reply: ['reply', 'replies'], tour: ['showing'], seller_conversation: ['seller talk'], offer: ['offer'],
  numbers_run: ['house with numbers run', 'houses with numbers run'], application: ['application'],
  application_followup: ['follow up'], work_item: ['work item'], venture_step: ['venture step'], call: ['call'],
  step: ['step done', 'steps done'],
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

export const kindPlural = (kind) => NOUNS[kind][1] ?? `${NOUNS[kind][0]}s`

/** The saved weekly target row for a goal, or null. The newest wins if there are two. */
export function targetRow(targets, goal) {
  return targets.filter((t) => isTargetRow(t, goal)).sort((a, b) => b.created.localeCompare(a.created))[0] ?? null
}
export const isTargetRow = (t, goal) => t.per === 'week' && t.measure.trim().toLowerCase() === MAIN[goal].target.toLowerCase()

/**
 * This week's daily work for a goal, in words. `failed` holds the sources that couldn't
 * be read, so a failed read is never shown as a zero, and a count that was never logged
 * is left out instead of shown as zero. `low` marks a week with no applications at all.
 */
export function weekStatus(counts, goal, today, { failed = new Set(), target = null, bookedToday = 0 } = {}) {
  const from = weekStart(today)
  const main = MAIN[goal].kind
  const source = (kind) => AUTO_SOURCE[kind] ?? 'log'
  const n = Object.fromEntries(MOVES[goal].map((kind) => [kind, sumBetween(counts, goal, kind, from, today).total]))
  const days = [...counts].filter(([id, c]) => id.startsWith(`${goal}|${main}|`) && c.total).map(([id]) => id.split('|')[2]).filter((d) => d <= today)
  const quiet = MOVES[goal].every((kind) => !n[kind] && !failed.has(source(kind)))
  const low = goal === 'jobs' && quiet

  const said = new Set()
  const parts = MOVES[goal].map((kind) => {
    if (failed.has(source(kind))) {
      if (said.has(source(kind))) return null
      said.add(source(kind)) // one source, one "couldn't read"
      return `${kindPlural(kind)}: couldn't read`
    }
    if (kind === main && target) return `${n[kind]} of ${target} ${kindPlural(kind)}`
    if (kind === main && low) return days.length ? `no applications, last one ${dayLabel(days.sort().at(-1), { month: 'long', day: 'numeric' })}` : 'no applications yet'
    if (n[kind] || (kind === main && (days.length || AUTO_SOURCE[kind]))) return countLabel(kind, n[kind])
    return null
  })
  if (goal === 'rentals' && bookedToday) parts.splice(-1, 0, `${countLabel('tour', bookedToday)} still to come today`)
  return { text: parts.filter(Boolean).join(', ') || 'no record yet', low, count: n[main], target }
}

/**
 * Everything the page and the Dashboard card both show.
 * @param clock { ms, today, minutes } from clockAt()
 * @param tours ISO times; a tour counts only once its time has passed
 */
export function summarize({ steps = [], log = [], tours = [], runs = [], applications = [], targets = [] }, clock, { failed, first, ask } = {}) {
  const { ms, today } = clock
  const past = (t) => new Date(t).getTime() <= ms
  const counts = countDays({ steps, log, tours: tours.filter(past).map(centralDay), runs, applications })
  const bookedToday = tours.filter((t) => !past(t) && centralDay(t) === today).length
  const byGoal = stepsByGoal(steps, today)
  const week = Object.fromEntries(GOALS.map(({ key }) => [
    key, weekStatus(counts, key, today, { failed, bookedToday, target: targetRow(targets, key)?.target || null }),
  ]))
  return {
    counts, byGoal, week, plan: planDay(byGoal, clock, { first, ask }),
    score: score(byGoal), streak: streak(counts, today), weeks: lastWeeks(today),
  }
}

export { dayLabel, nextWorkday, shiftDate, weekStart, weekdayOf }
