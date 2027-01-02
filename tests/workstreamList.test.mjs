import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isQuestionKey, parseQuestion, answerNotes, readAnswer, listGroup, openInOrder, lastPriority,
  placeAt, movedOn, checkedLabel, answerChange, changeByName,
} from '../src/lib/workstreamList.js'

const rec = (id, Priority, more = {}) => ({ id, fields: { Name: id, Status: 'Active', ...(Priority == null ? {} : { Priority }), ...more } })
const apply = (rows, updates) => {
  const m = Object.fromEntries(updates.map(u => [u.id, u.priority]))
  return openInOrder(rows.map(r => (r.id in m ? { ...r, fields: { ...r.fields, Priority: m[r.id] } } : r))).map(r => r.id)
}

test('only ws-question keys are questions', () => {
  assert.equal(isQuestionKey('ws-question:rec1:go-live'), true)
  assert.equal(isQuestionKey('ws-turnover:rec1:0'), false)
  assert.equal(isQuestionKey(''), false)
  assert.equal(isQuestionKey(undefined), false)
})

test('question body: default, custom and typed answers', () => {
  assert.deepEqual(parseQuestion('No real money moves.'), { why: 'No real money moves.', options: ['Yes', 'Not yet'], freeText: false })
  assert.deepEqual(parseQuestion(undefined), { why: '', options: ['Yes', 'Not yet'], freeText: false })
  assert.deepEqual(parseQuestion('Claude suggests yes.\nOptions: Yes | No'), { why: 'Claude suggests yes.', options: ['Yes', 'No'], freeText: false })
  assert.deepEqual(parseQuestion('options: text'), { why: '', options: [], freeText: true })
  assert.deepEqual(parseQuestion('Options:').options, ['Yes', 'Not yet'])
})

test('an answer round-trips through Notes and keeps what was there', () => {
  const n = answerNotes(' Yes ', '2027-01-02', 'PR 130')
  assert.equal(n, 'Answer: Yes (2027-01-02)\nPR 130')
  assert.equal(readAnswer(n), 'Yes')
  assert.equal(readAnswer(answerNotes('Change line 1\nand line 2 (the top)', '2027-01-02')), 'Change line 1\nand line 2 (the top)')
  assert.equal(readAnswer('just a note'), '')
  assert.equal(readAnswer(null), '')
})

test('list sections', () => {
  const g = (f, q = false) => listGroup(f, q)
  assert.equal(g({ Status: 'Done', Owner: 'Claude' }, true), 'done')
  assert.equal(g({ Status: 'Waiting', 'Waiting On': 'Thomas' }, true), 'answer')
  assert.equal(g({ Status: 'Waiting', 'Waiting On': ' thomas ' }), 'you')
  assert.equal(g({ Status: 'Waiting', 'Waiting On': 'Thomas, for the photos' }), 'you')
  assert.equal(g({ Status: 'Waiting', 'Waiting On': 'Angel', Owner: 'Claude' }), 'other')
  assert.equal(g({ Status: 'Blocked', 'Waiting On': 'TN Dept of Revenue', Owner: 'Thomas' }), 'other')
  assert.equal(g({ Status: 'Active', 'Waiting On': 'Lead questionnaires', Owner: 'Claude' }), 'claude')
  assert.equal(g({ Status: 'Active', Owner: 'Thomas' }), 'you')
  assert.equal(g({}), 'you')
})

test('order: priority first, blanks last by name, Done left out', () => {
  const rows = [rec('b'), rec('z', 30), rec('a'), rec('y', 10), rec('x', 5, { Status: 'Done' })]
  assert.deepEqual(openInOrder(rows).map(r => r.id), ['y', 'z', 'a', 'b'])
  assert.equal(lastPriority(rows), 40)
  assert.equal(lastPriority(rows, 'z'), 20)
  assert.equal(lastPriority([rec('a')]), 10)
})

test('a normal move changes one card', () => {
  const rows = [rec('a', 10), rec('b', 20), rec('c', 30), rec('d', 40)]
  assert.deepEqual(placeAt(rows, 'd', 1), [{ id: 'd', priority: 0 }])
  assert.deepEqual(placeAt(rows, 'd', 2), [{ id: 'd', priority: 15 }])
  assert.deepEqual(placeAt(rows, 'a', 4), [{ id: 'a', priority: 50 }])
  assert.deepEqual(placeAt(rows, 'b', 2), [])
  assert.deepEqual(placeAt(rows, 'zzz', 2), [])
})

test('every move lands on the place asked for, with tight, tied and blank priorities', () => {
  const sets = [
    [1, 2, 3, 4, 5], [10, 10, 10, 10], [5, 5, 6, 40, 41], [10, 20, null, null], [null, null, null], [-10, 0, 1, 2],
  ]
  for (const s of sets) {
    const rows = openInOrder(s.map((p, i) => rec(`r${i}`, p)))
    const ids = rows.map(r => r.id)
    for (const id of ids) {
      for (let pos = 1; pos <= ids.length; pos++) {
        const want = ids.filter(x => x !== id)
        want.splice(pos - 1, 0, id)
        assert.deepEqual(apply(rows, placeAt(rows, id, pos)), want, `${JSON.stringify(s)} ${id} to ${pos}`)
      }
    }
  }
})

test('places outside the list are pulled back in', () => {
  const rows = [rec('a', 10), rec('b', 20), rec('c', 30)]
  assert.deepEqual(apply(rows, placeAt(rows, 'a', 99)), ['b', 'c', 'a'])
  assert.deepEqual(apply(rows, placeAt(rows, 'c', -4)), ['c', 'a', 'b'])
  assert.deepEqual(apply(rows, placeAt(rows, 'c', NaN)), ['c', 'a', 'b'])
})

test('moved today counts finished tasks and answered questions', () => {
  const day = '2027-01-02'
  assert.equal(movedOn({ done: [{ done: true, completedAt: day }], questions: [] }, day), true)
  assert.equal(movedOn({ done: [], questions: [{ done: true, completedAt: day }] }, day), true)
  assert.equal(movedOn({ done: [{ done: true, completedAt: '2027-01-01' }], questions: [{ done: false, completedAt: '' }] }, day), false)
  assert.equal(movedOn({}, day), false)
})

test('last checked label', () => {
  assert.deepEqual(checkedLabel('2027-01-02', '2027-01-02'), { text: 'Checked today', stale: false })
  assert.deepEqual(checkedLabel('2026-12-28', '2027-01-02'), { text: 'Checked Dec 28', stale: false })
  assert.deepEqual(checkedLabel('2026-12-26', '2027-01-02'), { text: 'Checked Dec 26', stale: true })
  assert.deepEqual(checkedLabel('', '2027-01-02'), { text: 'Not checked yet', stale: true })
})

test('an answer hands the card to Claude, and Not yet only moves it down', () => {
  const rows = [rec('a', 10, { Status: 'Waiting', Owner: 'Thomas', 'Waiting On': 'Thomas' }), rec('b', 20), rec('c')]
  const yes = answerChange(rows[0], rows, 'Yes')
  assert.deepEqual(changeByName(yes.next), { Status: 'Active', Owner: 'Claude', 'Waiting On': null })
  assert.deepEqual(changeByName(yes.prev), { Status: 'Waiting', Owner: 'Thomas', 'Waiting On': 'Thomas' })
  const later = answerChange(rows[0], rows, 'Not yet')
  assert.deepEqual(later, { next: { priority: 30 }, prev: { priority: 10 } })
  assert.deepEqual(answerChange(rows[2], rows, 'Not yet'), { next: { priority: 30 }, prev: { priority: null } })
})
