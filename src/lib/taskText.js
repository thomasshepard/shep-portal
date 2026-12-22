// Pure text helpers for the Tasks page: smart quick add, Description checklists,
// initials and agent detection. No imports, so node:test can load this file directly.

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')

// Words that set the due date, longest first so "next week" wins over a stray "week".
const DATE_WORDS = [
  { re: /(^|\s)next\s+week(?=\s|$|[.,!?])/i, days: 7, label: 'Next week' },
  { re: /(^|\s)(tomorrow|tmrw|tmr)(?=\s|$|[.,!?])/i, days: 1, label: 'Tomorrow' },
  { re: /(^|\s)today(?=\s|$|[.,!?])/i, days: 0, label: 'Today' },
]

function addDays(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

/** Find one entry whose key starts with the typed text. Exact matches win; ties give null. */
function uniquePrefix(typed, entries) {
  const t = norm(typed)
  if (!t) return null
  const exact = entries.filter(e => e.keys.some(k => k === t))
  if (exact.length === 1) return exact[0].value
  if (exact.length > 1) return null
  const pre = entries.filter(e => e.keys.some(k => k.startsWith(t)))
  return pre.length === 1 ? pre[0].value : null
}

/**
 * Parse a quick-add line like "Pick up lumber tomorrow #Properties @Tony".
 *
 * opts:
 *   today      — 'YYYY-MM-DD' (local)
 *   categories — e.g. ['Happy Cuts', 'Properties', 'LLC', 'Manual']
 *   people     — [{ id, name }] the caller may assign to (empty for non-admins)
 *   meId       — current user's id ("@me" assigns to yourself)
 *
 * Returns { title, dueDate, dueLabel, module, assigneeId, assigneeName }.
 * Anything not recognised stays in the title, so nothing typed is lost.
 */
export function parseQuickAdd(text, { today, categories = [], people = [], meId = null } = {}) {
  let rest = ` ${String(text || '')} `
  let dueDate = null, dueLabel = null, module = null, assigneeId = null, assigneeName = null

  for (const { re, days, label } of DATE_WORDS) {
    const m = rest.match(re)
    if (m && today) {
      dueDate = addDays(today, days)
      dueLabel = label
      rest = rest.slice(0, m.index) + m[1] + rest.slice(m.index + m[0].length)
      break
    }
  }

  const catEntries = categories.map(c => ({ value: c, keys: [norm(c)] }))
  rest = rest.replace(/(^|\s)#([\w-]+)(?=\s|$)/g, (whole, sp, tag) => {
    if (module) return whole
    const hit = uniquePrefix(tag, catEntries)
    if (!hit) return whole
    module = hit
    return sp
  })

  const personEntries = people.map(p => {
    const words = String(p.name || '').split(/\s+/).filter(Boolean).map(norm)
    return { value: p, keys: [norm(p.name), ...words] }
  })
  rest = rest.replace(/(^|\s)@([\w.-]+)(?=\s|$)/g, (whole, sp, who) => {
    if (assigneeId) return whole
    if (meId && norm(who) === 'me') { assigneeId = meId; assigneeName = 'Me'; return sp }
    const hit = uniquePrefix(who, personEntries)
    if (!hit) return whole
    assigneeId = hit.id
    assigneeName = hit.name
    return sp
  })

  const title = rest.replace(/\s+/g, ' ').trim()
  return { title, dueDate, dueLabel, module, assigneeId, assigneeName }
}

// ── Checklists in Description ("- [ ] item" / "- [x] item") ───────────────────
const CHECK_RE = /^(\s*)[-*] \[( |x|X)\] ?(.*)$/

/** Split a description into lines: { kind: 'check', checked, text, line } or { kind: 'text', text, line }. */
export function parseChecklist(body) {
  return String(body || '').split('\n').map((raw, line) => {
    const m = raw.match(CHECK_RE)
    return m
      ? { kind: 'check', checked: m[2] !== ' ', text: m[3], line }
      : { kind: 'text', text: raw, line }
  })
}

export function hasChecklist(body) {
  return parseChecklist(body).some(l => l.kind === 'check')
}

/** Tick or untick the checklist item on `line`; every other character stays the same. */
export function toggleChecklistLine(body, line) {
  const lines = String(body || '').split('\n')
  const m = lines[line] != null ? lines[line].match(CHECK_RE) : null
  if (!m) return String(body || '')
  lines[line] = lines[line].replace(/\[( |x|X)\]/, m[2] === ' ' ? '[x]' : '[ ]')
  return lines.join('\n')
}

export function checklistProgress(body) {
  const checks = parseChecklist(body).filter(l => l.kind === 'check')
  return { done: checks.filter(c => c.checked).length, total: checks.length }
}

// ── People ────────────────────────────────────────────────────────────────────
export function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[words.length - 1][0]).toUpperCase()
}

/** Agents (Hermes) have internal accounts like hermes-agent@shep-portal.internal. */
export function isAgentProfile(profile) {
  const email = String(profile?.email || '').toLowerCase()
  if (email.endsWith('@shep-portal.internal')) return true
  return /^hermes\b/i.test(String(profile?.full_name || ''))
}
