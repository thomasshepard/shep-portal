// Pure helpers for the Workstreams list view (no imports, so node --test can load this directly).
// "task" and "question" here are the objects taskView() in workstreams.js returns.

export const QUESTION_PREFIX = 'ws-question:'

/** A question for Thomas is a normal task whose Source Key starts with "ws-question:". */
export function isQuestionKey(sourceKey) {
  return typeof sourceKey === 'string' && sourceKey.startsWith(QUESTION_PREFIX)
}

export const NOT_YET = 'Not yet'
const DEFAULT_OPTIONS = ['Yes', NOT_YET]

/**
 * A question's Body holds why it's asked, then an optional last line with the answers:
 *   "Options: Yes | No"   buttons with those words
 *   "Options: text"       a box to type in
 * With no Options line the buttons are Yes and Not yet.
 */
export function parseQuestion(body) {
  const lines = String(body ?? '').trim().split('\n')
  const m = /^options:\s*(.*)$/i.exec(lines[lines.length - 1].trim())
  if (!m) return { why: lines.join('\n').trim(), options: DEFAULT_OPTIONS, freeText: false }
  const why = lines.slice(0, -1).join('\n').trim()
  if (m[1].trim().toLowerCase() === 'text') return { why, options: [], freeText: true }
  const options = m[1].split('|').map(s => s.trim()).filter(Boolean)
  return { why, options: options.length ? options : DEFAULT_OPTIONS, freeText: false }
}

/** Notes text after an answer. Anything already in Notes stays below it. */
export function answerNotes(answer, ymd, existing = '') {
  const line = `Answer: ${String(answer).trim()} (${ymd})`
  return existing?.trim() ? `${line}\n${existing.trim()}` : line
}

/** The answer saved by answerNotes, or '' if there is none. */
export function readAnswer(notes) {
  const m = /^Answer: ([\s\S]*?) \(\d{4}-\d{2}-\d{2}\)$/m.exec(String(notes ?? ''))
  return m ? m[1] : ''
}

export const LIST_GROUPS = [
  { key: 'answer', label: 'Needs your answer' },
  { key: 'you',    label: 'Yours to do' },
  { key: 'claude', label: 'With Claude' },
  { key: 'other',  label: 'Waiting on someone else' },
  { key: 'done',   label: 'Done' },
]

const AI_OWNERS = new Set(['Claude', 'Muse'])

/** Which list section a workstream belongs in. `me` is the name used in Waiting On for the person reading. */
export function listGroup(fields, hasOpenQuestion, me = 'Thomas') {
  const f = fields || {}
  if (f.Status === 'Done') return 'done'
  if (hasOpenQuestion) return 'answer'
  const waitingOn = String(f['Waiting On'] ?? '').trim()
  const stopped = f.Status === 'Waiting' || f.Status === 'Blocked'
  if (stopped && waitingOn) {
    const w = waitingOn.toLowerCase()
    if (w.split(/[^a-z]+/)[0] === me.toLowerCase()) return 'you'
    if (w === 'claude') return 'claude'
    return 'other'
  }
  return AI_OWNERS.has(f.Owner) ? 'claude' : 'you'
}

const prio = r => (typeof r.fields?.Priority === 'number' ? r.fields.Priority : null)

/** Priority low to high, then cards with no priority by name. */
export function byPriority(a, b) {
  const pa = prio(a), pb = prio(b)
  if (pa !== pb) {
    if (pa === null) return 1
    if (pb === null) return -1
    return pa - pb
  }
  return String(a.fields?.Name ?? '').localeCompare(String(b.fields?.Name ?? ''))
}

/** Open workstreams in list order. A card's place is its index here plus one. */
export function openInOrder(records) {
  return records.filter(r => r.fields?.Status !== 'Done').sort(byPriority)
}

/** A priority that puts a card after every card that already has one. */
export function lastPriority(records, exceptId) {
  const nums = records.filter(r => r.id !== exceptId).map(prio).filter(n => n !== null)
  return nums.length ? Math.max(...nums) + 10 : 10
}

/**
 * Priority changes that move card `id` to place `position` (1 is first) in `ordered`.
 * Priorities are spaced by 10, so a move usually changes one card. Cards are
 * renumbered only when there is no room between two neighbours.
 * Returns [{ id, priority }].
 */
export function placeAt(ordered, id, position) {
  const card = ordered.find(r => r.id === id)
  if (!card) return []
  const rest = ordered.filter(r => r.id !== id)
  const at = Math.min(Math.max(Math.round(position) || 1, 1), rest.length + 1) - 1
  if (ordered[at]?.id === id) return []

  const before = at > 0 ? prio(rest[at - 1]) : null
  const after = at < rest.length ? prio(rest[at]) : null
  if (at === 0 && after !== null) return [{ id, priority: after - 10 }]
  if (at > 0 && before !== null) {
    if (after === null) return [{ id, priority: before + 10 }]
    if (after - before >= 2) return [{ id, priority: Math.floor((before + after) / 2) }]
  }

  // No room, or a neighbour has no priority: number everything up to the new
  // place, and keep going only while the next card would still collide.
  const next = [...rest.slice(0, at), card, ...rest.slice(at)]
  const updates = []
  let last = null
  for (let i = 0; i < next.length; i++) {
    const cur = prio(next[i])
    const moved = next[i].id === id
    if (!moved && cur !== null && (last === null || cur > last)) { last = cur; continue }
    if (!moved && cur === null && i > at) break
    last = last === null ? 10 : last + 10
    updates.push({ id: next[i].id, priority: last })
  }
  return updates
}

/** True when a task on this workstream was finished on `ymd`. */
export function movedOn(tasks, ymd) {
  return [...(tasks.done || []), ...(tasks.questions || [])].some(t => t.done && t.completedAt === ymd)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** { text, stale } for the Last Checked date. A card not checked for a week reads as stale. */
export function checkedLabel(lastChecked, todayYmd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(lastChecked ?? ''))
  if (!m) return { text: 'Not checked yet', stale: true }
  const [y, mo, d] = m.slice(1).map(Number)
  const [ty, tm, td] = todayYmd.split('-').map(Number)
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(y, mo - 1, d)) / 86400000)
  const date = `${MONTHS[mo - 1]} ${d}`
  if (days <= 0) return { text: 'Checked today', stale: false }
  return { text: `Checked ${date}`, stale: days >= 7 }
}

/**
 * What an answer does to its card. "Not yet" leaves the question open and moves the
 * card after every other card. Any other answer hands the card to Claude.
 * Returns { next, prev } keyed like WF in workstreams.js, so prev undoes next.
 */
export function answerChange(ws, records, answer) {
  const f = ws.fields || {}
  if (answer === NOT_YET) {
    return { next: { priority: lastPriority(records, ws.id) }, prev: { priority: prio(ws) } }
  }
  return {
    next: { status: 'Active', owner: 'Claude', waitingOn: null },
    prev: { status: f.Status || 'Active', owner: f.Owner || null, waitingOn: f['Waiting On'] || null },
  }
}

const FIELD_NAMES = { status: 'Status', owner: 'Owner', waitingOn: 'Waiting On', priority: 'Priority' }

/** A change from answerChange keyed by Airtable field name, for updating records already on screen. */
export function changeByName(change) {
  return Object.fromEntries(Object.entries(change).map(([k, v]) => [FIELD_NAMES[k], v]))
}
