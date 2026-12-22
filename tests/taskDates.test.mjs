import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  localYmd, addDaysYmd, nextWeekYmd, daysUntil, overdueTier, chunk, catchUpKeyAction,
} from '../src/lib/taskDates.js'

test('localYmd uses the local calendar day', () => {
  assert.equal(localYmd(new Date(2026, 11, 22, 23, 30)), '2026-12-22')
  assert.equal(localYmd(new Date(2027, 0, 5)), '2027-01-05')
})

test('addDaysYmd crosses months, years and leap days', () => {
  assert.equal(addDaysYmd('2026-12-28', 7), '2027-01-04')
  assert.equal(addDaysYmd('2028-02-27', 2), '2028-02-29')
  assert.equal(addDaysYmd('2026-03-01', -1), '2026-02-28')
})

test('nextWeekYmd is seven days out, like the drawer preset', () => {
  assert.equal(nextWeekYmd('2026-12-22'), '2026-12-29')
})

test('daysUntil counts whole days, negative when late', () => {
  assert.equal(daysUntil('2026-12-22', '2026-12-22'), 0)
  assert.equal(daysUntil('2026-12-21', '2026-12-22'), -1)
  assert.equal(daysUntil('2026-05-11', '2026-12-22'), -225)
  assert.equal(daysUntil('2027-01-01', '2026-12-22'), 10)
  assert.equal(daysUntil('', '2026-12-22'), null)
  assert.equal(daysUntil(null, '2026-12-22'), null)
  // DST change in March doesn't shift the count
  assert.equal(daysUntil('2027-03-15', '2027-03-13'), 2)
})

test('overdueTier boundaries', () => {
  assert.equal(overdueTier(0), null)
  assert.equal(overdueTier(null), null)
  assert.equal(overdueTier(1), 'recent')
  assert.equal(overdueTier(7), 'recent')
  assert.equal(overdueTier(8), 'aging')
  assert.equal(overdueTier(30), 'aging')
  assert.equal(overdueTier(31), 'stale')
  assert.equal(overdueTier(225), 'stale')
})

test('chunk groups into tens by default', () => {
  const ids = Array.from({ length: 23 }, (_, i) => i)
  const groups = chunk(ids)
  assert.deepEqual(groups.map(g => g.length), [10, 10, 3])
  assert.deepEqual(groups.flat(), ids)
  assert.deepEqual(chunk([]), [])
  assert.deepEqual(chunk([1, 2, 3], 2), [[1, 2], [3]])
  assert.throws(() => chunk([1], 0))
})

test('catchUpKeyAction maps T, W, S, D', () => {
  assert.equal(catchUpKeyAction('t'), 'today')
  assert.equal(catchUpKeyAction('W'), 'nextWeek')
  assert.equal(catchUpKeyAction('s'), 'noDate')
  assert.equal(catchUpKeyAction('D'), 'done')
  assert.equal(catchUpKeyAction('x'), null)
})
