// Made-up numbers only: this repo is public.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { centralDay, centralMinutes, centralToday, clockAt, nextWorkday, shiftDate, weekStart } from '../src/lib/centralDate.js'
import {
  answeredByWeek, anyGoalMoved, bestTimeMinutes, channelSplit, countDays, dayDetail, housesRented, lastWeeks, monthTotal,
  movedCount, stepsByGoal, score, streak, sumBetween, summarize, targetRow, uniqueCalls, webLink, weeklyTotals,
} from '../src/lib/progressMath.js'

// 2030-01-07 is a Monday.
const MON = '2030-01-07'
let n = 0
const row = (o) => ({ id: `r${++n}`, key: `tap:${n}`, date: MON, goal: 'rentals', kind: 'reply', channel: '', who: '', count: 1, source: 'tap', ...o })
const step = (o) => ({ id: `s${++n}`, created: '2030-01-01T00:00:00.000Z', goal: 'jobs', status: 'Open', when: '', doneAt: '', createdBy: 'claude', bestTime: '', text: 'x', ...o })
const at = (iso) => clockAt(Date.parse(iso))
const NOON = at('2030-01-07T18:00:00Z') // Monday noon, Central
const keys = (entries) => entries.map((e) => e.goal.key)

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
  assert.equal(byGoal[0].suggested.goal, 'rentals')
})

test('two open steps: the oldest shows, the other stays in view to drop', () => {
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

test('weekly bars and day detail', () => {
  const data = {
    log: [row({ channel: 'zillow', count: 2 }), row({ goal: 'deals', kind: 'offer' })],
    tours: ['2030-01-07T17:00:00Z', '2030-02-01T17:00:00Z'], runs: ['2030-01-02'],
    steps: [step({ goal: 'sparta', status: 'Done', doneAt: '2030-01-07T15:00:00Z' })],
  }
  const s = summarize(data, NOON)
  assert.deepEqual(weeklyTotals(s.counts, 'deals', 'numbers_run', s.weeks), [0, 0, 1, 0])
  assert.deepEqual(dayDetail(s.counts, MON), ['2 replies', '1 showing', '1 offer', '1 step done'])
})

test('Central clock: summer, winter and midnight, whatever zone the device is in', () => {
  assert.equal(centralMinutes(new Date('2030-01-07T15:05:00Z')), 9 * 60 + 5)
  assert.equal(centralMinutes(new Date('2030-07-08T14:05:00Z')), 9 * 60 + 5)
  assert.equal(centralMinutes(new Date('2030-01-08T06:00:00Z')), 0)
  assert.deepEqual(at('2030-01-08T05:59:00Z'), { ms: Date.parse('2030-01-08T05:59:00Z'), today: MON, minutes: 23 * 60 + 59 })
})

test('the next step after Saturday is Monday', () => {
  assert.equal(nextWorkday('2030-01-04'), '2030-01-05')
  assert.equal(nextWorkday('2030-01-05'), MON)
  assert.equal(nextWorkday('2030-01-06'), MON)
  assert.equal(nextWorkday('2029-12-31'), '2030-01-01')
})

test('best time: usual ways to write it, and anything unreadable means any time', () => {
  for (const [text, minutes] of [
    ['9:00 AM', 540], ['9 am', 540], [' 9am ', 540], ['12:30 PM', 750], ['12 a.m.', 0], ['14:30', 870],
    ['', null], [undefined, null], ['morning', null], ['9', null], ['25:00', null], ['13 PM', null], ['9:75 AM', null], ['after 9 AM', null],
  ]) assert.equal(bestTimeMinutes(text), minutes, String(text))
})

test('only normal web links open', () => {
  assert.equal(webLink(' https://example.com/a?b=1 '), 'https://example.com/a?b=1')
  assert.equal(webLink('http://example.com'), 'http://example.com/')
  for (const bad of ['', null, 'javascript:alert(1)', 'data:text/html,x', 'JaVaScRiPt:1', '//example.com', 'example.com', 'file:///a', 'mailto:a@example.com']) assert.equal(webLink(bad), '', String(bad))
})

test('today shows steps dated today or earlier or with no date, and holds later ones', () => {
  const steps = [
    step({ goal: 'rentals', when: MON }), step({ goal: 'jobs', when: '2030-01-04' }), step({ goal: 'deals' }),
    step({ goal: 'sparta', when: '2030-01-08' }), step({ goal: 'ventures', status: 'Dropped', when: MON }),
  ]
  const s = summarize({ steps }, NOON)
  assert.deepEqual(s.score, { done: 0, total: 3 })
  assert.equal(s.plan.lead.goal.key, 'jobs') // late goes first
  assert.deepEqual(keys(s.plan.rest), ['rentals', 'deals'])
  assert.deepEqual(keys(s.plan.moved), ['sparta'])
  assert.deepEqual(keys(s.plan.empty), ['ventures'])
  // 11:59 PM still holds it, midnight lets it through.
  assert.deepEqual(keys(summarize({ steps }, at('2030-01-08T05:59:00Z')).plan.moved), ['sparta'])
  assert.equal(summarize({ steps }, at('2030-01-08T06:00:00Z')).plan.moved.length, 0)
})

test('a step waits for its best time, then takes its normal place', () => {
  const steps = [step({ goal: 'rentals', when: '2030-01-05', bestTime: '9:00 AM' }), step({ goal: 'jobs' }), step({ goal: 'deals', bestTime: 'whenever' })]
  const lead = (iso, choice) => summarize({ steps }, at(iso), choice).plan.lead?.goal.key
  assert.equal(lead('2030-01-07T10:30:00Z'), 'jobs') // 4:30 AM
  assert.equal(lead('2030-01-07T14:59:00Z'), 'jobs')
  assert.equal(lead('2030-01-07T15:00:00Z'), 'rentals') // 9:00 AM
  assert.equal(lead('2030-01-07T10:30:00Z', { first: steps[0].id }), 'rentals') // his own pick beats the clock
  assert.equal(lead('2030-01-07T18:00:00Z', { first: steps[2].id }), 'deals')

  const only = summarize({ steps: [steps[0]] }, at('2030-01-07T10:30:00Z')).plan
  assert.equal(only.lead, null)
  assert.deepEqual(keys(only.rest), ['rentals'])
})

test('two open steps for a goal: the one he set leads, and the other is never hidden', () => {
  const claude = step({ when: '2030-01-04', created: '2030-01-01T00:00:00.000Z' })
  const his = step({ when: MON, createdBy: 'thomas', created: '2030-01-06T00:00:00.000Z' })
  const jobs = stepsByGoal([claude, his], MON).find((g) => g.goal.key === 'jobs')
  assert.equal(jobs.open.id, his.id)
  assert.deepEqual(jobs.extraOpen.map((s) => s.id), [claude.id])
  const later = [step({ when: '2030-01-08' }), step({ when: '2030-01-09', createdBy: 'thomas' })]
  assert.equal(stepsByGoal(later, MON).find((g) => g.goal.key === 'jobs').later.id, later[1].id)
})

test("what's next shows only while the goal is finished with nothing lined up", () => {
  const done = step({ status: 'Done', doneAt: '2030-01-07T15:00:00Z' })
  const ask = (...more) => summarize({ steps: [done, ...more] }, NOON, { ask: 'jobs' }).plan.ask?.goal.key ?? null
  assert.equal(ask(), 'jobs')
  assert.equal(ask(step({ status: 'Suggested' })), 'jobs')
  assert.equal(ask(step({ when: '2030-01-08' })), null)
  assert.equal(ask(step({ when: MON })), null)
  assert.equal(summarize({ steps: [done] }, NOON, { ask: 'deals' }).plan.ask, null)
  assert.equal(summarize({ steps: [done] }, at('2030-01-08T18:00:00Z'), { ask: 'jobs' }).plan.ask, null)
})

test('a finished step moves its goal, on its own line, and never adds to replies', () => {
  const steps = [step({ goal: 'rentals', status: 'Done', doneAt: '2030-01-08T04:00:00Z' }), step({ goal: 'ventures', status: 'Done', doneAt: '2030-01-05T18:00:00Z' })]
  const s = summarize({ steps, log: [row({ count: 5, source: 'claude' })] }, NOON)
  assert.equal(sumBetween(s.counts, 'rentals', 'reply', MON, MON).total, 5)
  assert.equal(movedCount(s.counts, 'rentals', MON), 5) // the larger of the two, not 6
  assert.equal(movedCount(s.counts, 'ventures', '2030-01-05'), 1)
  assert.equal(s.week.rentals.text, '5 replies, 1 step done')
  assert.equal(s.streak, 2) // Saturday by a step alone, then Monday
  assert.equal(anyGoalMoved(countDays({ steps: [step({}), step({ status: 'Dropped', doneAt: '2030-01-07T15:00:00Z' })] }), MON), false)
})

test('a showing counts once its time has passed', () => {
  const tours = ['2030-01-07T17:59:00Z', '2030-01-07T18:01:00Z', '2030-01-08T18:00:00Z']
  const s = summarize({ tours }, NOON)
  assert.equal(movedCount(s.counts, 'rentals', MON), 1)
  assert.equal(s.week.rentals.text, '1 showing, 1 showing still to come today')
  assert.equal(movedCount(summarize({ tours: [tours[1]] }, NOON).counts, 'rentals', MON), 0)
})

test('the week in words: never logged, a quiet week, no applications, and failed reads', () => {
  const lastWeek = '2030-01-02'
  const s = summarize({ log: [row({ date: lastWeek })], applications: [lastWeek, '2029-12-20'] }, NOON)
  assert.equal(s.week.rentals.text, '0 replies')
  assert.equal(s.week.deals.text, 'no record yet')
  assert.equal(s.week.sparta.text, 'no record yet')
  assert.deepEqual([s.week.jobs.text, s.week.jobs.low], ['no applications, last one January 2', true])
  assert.equal(summarize({}, NOON).week.jobs.text, 'no applications yet')
  const busy = summarize({ steps: [step({ status: 'Done', doneAt: '2030-01-07T15:00:00Z' })] }, NOON).week.jobs
  assert.deepEqual([busy.text, busy.low], ['0 applications, 1 step done', false])

  const failed = summarize({}, NOON, { failed: new Set(['log', 'applications']) }).week
  assert.equal(failed.rentals.text, "replies: couldn't read")
  assert.deepEqual([failed.jobs.text, failed.jobs.low], ["applications: couldn't read, follow ups: couldn't read", false])
})

test('a target shows only when it is set, by its fixed name, per week', () => {
  const target = (o) => ({ id: `t${++n}`, created: '2030-01-01', measure: 'Renter replies', per: 'week', target: 10, ...o })
  const week = (targets) => summarize({ targets, log: [row({ count: 4 })] }, NOON).week.rentals
  assert.deepEqual([week([]).text, week([]).target], ['4 replies', null])
  assert.equal(week([target({})]).text, '4 of 10 replies')
  assert.equal(week([target({ target: 0 })]).target, null)
  assert.equal(week([target({ per: 'month' })]).target, null)
  assert.equal(week([target({}), target({ target: 20, created: '2030-01-05' })]).target, 20)
  assert.equal(targetRow([target({ measure: 'Something else' })], 'rentals'), null)
})
