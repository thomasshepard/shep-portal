import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseQuickAdd, parseChecklist, hasChecklist, toggleChecklistLine, checklistProgress, initials, isAgentProfile,
} from '../src/lib/taskText.js'
import { friendlyDate } from '../src/lib/taskDates.js'

const CATS = ['Happy Cuts', 'Properties', 'LLC', 'Manual']
const PEOPLE = [
  { id: 'u-tony', name: 'Tony Gutierrez' },
  { id: 'u-gab', name: 'Gabrielle Shepard' },
  { id: 'u-jan', name: 'Janine Cruz' },
  { id: 'u-her', name: 'Hermes Agent' },
]
const opts = { today: '2026-12-22', categories: CATS, people: PEOPLE, meId: 'u-me' }

test('the example from the plan', () => {
  const r = parseQuickAdd('Pick up lumber tomorrow #Properties @Tony', opts)
  assert.equal(r.title, 'Pick up lumber')
  assert.equal(r.dueDate, '2026-12-23')
  assert.equal(r.dueLabel, 'Tomorrow')
  assert.equal(r.module, 'Properties')
  assert.equal(r.assigneeId, 'u-tony')
})

test('today and next week, across a year end', () => {
  assert.equal(parseQuickAdd('Call bank today', opts).dueDate, '2026-12-22')
  const r = parseQuickAdd('Renew permit next week', opts)
  assert.equal(r.dueDate, '2026-12-29')
  assert.equal(r.title, 'Renew permit')
  assert.equal(parseQuickAdd('File taxes next week', { ...opts, today: '2026-12-28' }).dueDate, '2027-01-04')
})

test('plain text is left alone', () => {
  const r = parseQuickAdd('Fix todays leak', opts)
  assert.equal(r.title, 'Fix todays leak')
  assert.equal(r.dueDate, null)
  assert.equal(r.module, null)
  assert.equal(r.assigneeId, null)
})

test('category tags: case, spacing and unique prefixes', () => {
  assert.equal(parseQuickAdd('Mow #happycuts', opts).module, 'Happy Cuts')
  assert.equal(parseQuickAdd('Mow #Happy-Cuts', opts).module, 'Happy Cuts')
  assert.equal(parseQuickAdd('Annual report #llc', opts).module, 'LLC')
  assert.equal(parseQuickAdd('Roof #prop', opts).module, 'Properties')
  const unknown = parseQuickAdd('Ship it #urgent', opts)
  assert.equal(unknown.module, null)
  assert.equal(unknown.title, 'Ship it #urgent')
})

test('people: first name, last name, @me, unknown and non-admin', () => {
  assert.equal(parseQuickAdd('Send W-9 @janine', opts).assigneeId, 'u-jan')
  assert.equal(parseQuickAdd('Draft lease @Gutierrez', opts).assigneeId, 'u-tony')
  assert.equal(parseQuickAdd('Research @hermes', opts).assigneeName, 'Hermes Agent')
  assert.equal(parseQuickAdd('Note to self @me', opts).assigneeId, 'u-me')
  const unknown = parseQuickAdd('Ask @bob about it', opts)
  assert.equal(unknown.assigneeId, null)
  assert.equal(unknown.title, 'Ask @bob about it')
  const nonAdmin = parseQuickAdd('Pick up lumber @Tony', { ...opts, people: [] })
  assert.equal(nonAdmin.assigneeId, null)
  assert.equal(nonAdmin.title, 'Pick up lumber @Tony')
})

test('ambiguous person prefix assigns nobody', () => {
  const people = [{ id: 'a', name: 'Sam Lee' }, { id: 'b', name: 'Samantha Ray' }]
  assert.equal(parseQuickAdd('x @sa', { ...opts, people }).assigneeId, null)
  assert.equal(parseQuickAdd('x @sam', { ...opts, people }).assigneeId, 'a') // exact first name wins
})

test('emails are not mistaken for people', () => {
  const r = parseQuickAdd('Email bob@example.com today', opts)
  assert.equal(r.title, 'Email bob@example.com')
  assert.equal(r.assigneeId, null)
})

test('checklists parse, toggle and count', () => {
  const body = 'Trailer brakes\n- [ ] Check pads\n- [x] Bleed lines\n  - [ ] Test drive\nDone after.'
  const lines = parseChecklist(body)
  assert.equal(lines.length, 5)
  assert.deepEqual(lines.filter(l => l.kind === 'check').map(l => [l.text, l.checked]), [
    ['Check pads', false], ['Bleed lines', true], ['Test drive', false],
  ])
  assert.equal(hasChecklist(body), true)
  assert.equal(hasChecklist('No list here\n- plain bullet'), false)
  assert.deepEqual(checklistProgress(body), { done: 1, total: 3 })

  const ticked = toggleChecklistLine(body, 1)
  assert.equal(ticked.split('\n')[1], '- [x] Check pads')
  assert.equal(toggleChecklistLine(ticked, 1), body)
  assert.equal(toggleChecklistLine(body, 2).split('\n')[2], '- [ ] Bleed lines')
  assert.equal(toggleChecklistLine(body, 0), body) // not a checklist line
  assert.equal(toggleChecklistLine(body, 99), body)
  // only that line changes
  const a = body.split('\n'), b = ticked.split('\n')
  assert.deepEqual(a.filter((_, i) => i !== 1), b.filter((_, i) => i !== 1))
})

test('initials and agent detection', () => {
  assert.equal(initials('Tony Gutierrez'), 'TG')
  assert.equal(initials('Gabrielle'), 'GA')
  assert.equal(initials('Mary Ann Smith'), 'MS')
  assert.equal(initials(''), '?')
  assert.equal(isAgentProfile({ email: 'hermes-agent@shep-portal.internal', full_name: 'Hermes Agent' }), true)
  assert.equal(isAgentProfile({ full_name: 'Hermes Agent' }), true)
  assert.equal(isAgentProfile({ email: 'janine@example.com', full_name: 'Janine Cruz' }), false)
})

test('friendlyDate', () => {
  assert.equal(friendlyDate('2026-05-11', '2026-12-22'), 'Mon, May 11')
  assert.equal(friendlyDate('2027-01-04', '2026-12-22'), 'Mon, Jan 4, 2027')
  assert.equal(friendlyDate('', '2026-12-22'), '')
})
