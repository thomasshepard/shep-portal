// Made-up numbers only: this repo is public.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { centralDay, centralToday, shiftDate, weekStart } from '../src/lib/centralDate.js'
import {
  answeredByWeek, channelSplit, countDays, dayDetail, housesRented, lastWeeks, monthTotal,
  movedCount, stepsByGoal, score, streak, sumBetween, summarize, uniqueCalls, weekLine, weeklyTotals,
} from '../src/lib/progressMath.js'

// 2030-01-07 is a Monday.
const MON = '2030-01-07'
let n = 0
const row = (o) => ({ id: `r${++n}`, key: `tap:${n}`, date: MON, goal: 'rentals', kind: 'reply', channel: '', who: '', count: 1, source: 'tap', ...o })
const step = (o) => ({ id: `s${++n}`, created: '2030-01-01T00:00:00.000Z', goal: 'jobs', status: 'Open', doneAt: '', text: 'x', ...o })

test('late evening taps land on the Central day, and weeks start Monday', () => {
  assert.equal(centralToday(new Date('2030-01-08T05:30:00Z')), '2030-01-07')
  assert.equal(centralDay('2030-07-08T04:30:00Z'), '2030-07-07')
  assert.equal(centralDay('nope'), '')
  assert.equal(weekStart('2030-01-13'), MON)
  assert.equal(weekStart(MON), MON)
  assert.deepEqual(lastWeeks('2030-01-10'), ['2029-12-17', '2029-12-24', '2029-12-31', MON])
})

test('a tap and a Claude row for the same kind, channel and day show the larger', () => {
  const counts = countDays({ log: [
    row({ channel: 'text' }), row({ channel: 'text' }),
    row({ channel: 'text', source: 'claude', count: 5 }),
    row({ channel: 'zillow', source: 'claude', count: 3 }),
  ] })
  const { total, channels } = sumBetween(counts, 'rentals', 'reply', MON, MON)
  assert.equal(total, 8)
  assert.deepEqual(channels, { text: 5, zillow: 3 })
  assert.equal(channelSplit(channels), '3 Zillow, 5 texts')
})

test('a logged text adds one reply and shows as a text', () => {
  const before = [row({ channel: 'zillow', source: 'claude', count: 2 })]
  const total = (log) => sumBetween(countDays({ log }), 'rentals', 'reply', MON, MON)
  assert.equal(total(before).total, 2)
  const after = total([...before, row({ channel: 'text' })])
  assert.equal(after.total, 3)
  assert.equal(channelSplit(after.channels), '2 Zillow, 1 text')
})

test('a sorted recording and a tapped call on one day are not added together', () => {
  const counts = countDays({ log: [row({ channel: 'call' }), row({ channel: 'call', key: 'call:2030-01-07T18:00:00.000Z' })] })
  assert.equal(movedCount(counts, 'rentals', MON), 1)
})

test('a call sorted to None moves no goal, and an unsorted call is never in the log', () => {
  const counts = countDays({ log: [row({ goal: 'none', kind: 'call', channel: 'call', key: 'call:x' })] })
  assert.equal(counts.size, 0)
})

test('results and week totals never count as movement', () => {
  const counts = countDays({ log: [
    row({ goal: 'deals', kind: 'contract' }), row({ goal: 'jobs', kind: 'interview' }),
    row({ kind: 'renter_wrote', source: 'claude', count: 9 }), row({ kind: 'renter_answered_24h', source: 'claude', count: 3 }),
  ] })
  for (const g of ['rentals', 'deals', 'jobs']) assert.equal(movedCount(counts, g, MON), 0)
  assert.deepEqual(answeredByWeek(counts, [shiftDate(MON, -7), MON]), [null, { wrote: 9, answered: 3, percent: 33 }])
})

test('a tapped tour does not double one already on the tenant list', () => {
  const counts = countDays({ log: [row({ kind: 'tour' })], tours: [MON, MON] })
  assert.equal(movedCount(counts, 'rentals', MON), 2)
})

test('streak: Sundays neither add nor break, an empty today waits, a gap ends it', () => {
  const on = (...days) => countDays({ applications: days })
  // Thu 3, Fri 4, Sat 5, (Sun 6), Mon 7
  assert.equal(streak(on('2030-01-03', '2030-01-04', '2030-01-05', MON), MON), 4)
  assert.equal(streak(on('2030-01-04', '2030-01-05', '2030-01-06', MON), MON), 3)
  assert.equal(streak(on('2030-01-04', '2030-01-05', MON), '2030-01-08'), 3)
  assert.equal(streak(on('2030-01-05'), MON), 1)
  assert.equal(streak(on('2030-01-05'), '2030-01-06'), 1)
  assert.equal(streak(on('2030-01-03', '2030-01-05'), '2030-01-05'), 1)
  assert.equal(streak(on(), MON), 0)
})

test('score counts goals finished today out of goals with a step', () => {
  const steps = [
    step({ goal: 'jobs' }),
    step({ goal: 'deals', status: 'Done', doneAt: '2030-01-08T04:00:00.000Z' }), // 10 PM Monday, Central
    step({ goal: 'sparta', status: 'Done', doneAt: '2030-01-06T18:00:00.000Z' }),
    step({ goal: 'rentals', status: 'Suggested' }),
  ]
  const byGoal = stepsByGoal(steps, MON)
  assert.deepEqual(byGoal.map((g) => g.goal.key), ['rentals', 'jobs', 'deals', 'sparta', 'ventures'])
  assert.deepEqual(score(byGoal), { done: 1, total: 2 })
  assert.equal(byGoal[0].suggested.length, 1)
})

test('two open steps: the oldest shows, the other is offered to drop', () => {
  const old = step({ created: '2030-01-01T00:00:00.000Z' })
  const recent = step({ created: '2030-01-02T00:00:00.000Z' })
  const jobs = stepsByGoal([recent, old], MON).find((g) => g.goal.key === 'jobs')
  assert.equal(jobs.open.id, old.id)
  assert.deepEqual(jobs.extraOpen.map((s) => s.id), [recent.id])
})

test('houses rented: closed, future and ended leases are out, overlaps count once', () => {
  const lease = (o) => ({ status: 'Open', start: '2029-06-01', end: '', rent: 100, houses: ['a'], ...o })
  const leases = [
    lease({}), lease({ start: '2030-01-01', rent: 120 }),
    lease({ houses: ['b'], status: 'Closed' }),
    lease({ houses: ['c'], start: '2030-02-01' }),
    lease({ houses: ['d'], status: '', end: MON, rent: 50 }),
    lease({ houses: ['sold'] }),
  ]
  const ids = ['a', 'b', 'c', 'd']
  assert.deepEqual(housesRented(leases, ids, MON), { rentedIds: ['a', 'd'], emptyIds: ['b', 'c'], monthlyRent: 170 })
  assert.deepEqual(housesRented(leases, ids, '2030-01-08').rentedIds, ['a'])
})

test('duplicate recordings count once, and cash is summed by month', () => {
  const at = '2030-01-07T18:00:00.000Z'
  assert.equal(uniqueCalls([{ recordedAt: at }, { recordedAt: at }, { recordedAt: '2030-01-07T19:00:00.000Z' }, { recordedAt: '' }]).length, 2)
  assert.equal(monthTotal([{ date: '2030-01-07', amount: 10 }, { date: '2030-01-31', amount: 5 }, { date: '2029-12-31', amount: 99 }], '2030-01'), 15)
})

test('weekly bars, day detail and the one-line summary', () => {
  const data = { log: [row({ channel: 'zillow', count: 2 }), row({ goal: 'deals', kind: 'offer' })], tours: [MON, '2030-02-01'], runs: ['2030-01-02'] }
  const s = summarize(data, MON)
  assert.deepEqual(weeklyTotals(s.counts, 'deals', 'numbers_run', s.weeks), [0, 0, 1, 0])
  assert.deepEqual(dayDetail(s.counts, MON), ['2 replies', '1 tour', '1 offer'])
  assert.equal(weekLine(s.counts, 'rentals', MON), '2 replies, 1 tour')
  assert.equal(weekLine(s.counts, 'deals', MON, new Set(['runs'])), "0 seller conversations, 1 offer, houses with numbers run: couldn't read")
})
