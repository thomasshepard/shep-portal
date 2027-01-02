// Recording a payout, against a fake Airtable that behaves like the real one where
// it matters: links fill in on both tables, a batch saves whole or not at all, and a
// write can save even though its answer never arrives. All names and prices are made up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { S2S_BASE_ID, TABLES, ITEM, PAYOUT, OWN_CONSIGNOR_ID, createApi } from '../src/lib/stuff2soldBase.js'
import {
  createPayoutRecorder, isOwed, payoutTotal, payoutTitle, payoutNotice, unfinishedPayouts, validatePayout,
} from '../src/lib/stuff2soldPayout.js'

const OWNER = 'recOwnerA'
const now = new Date(2027, 0, 15, 23, 30)

const item = (id, over = {}) => ({
  id,
  fields: {
    [ITEM.NAME]: `Item ${id}`, [ITEM.STATUS]: 'Sold', [ITEM.OWNER]: [OWNER], [ITEM.OWNER_PAYOUT]: 10, ...over,
  },
})

function fakeAirtable(items) {
  const db = { items: new Map(items.map(i => [i.id, structuredClone(i)])), payouts: [], calls: [] }
  // db.fail(method, table, nth) returns undefined, 'refuse' (nothing saved) or 'lost' (saved, no answer).
  db.fail = () => undefined
  const seen = {}
  const answer = (status, body) => ({ ok: status < 300, status, json: async () => structuredClone(body) })

  function write(method, table, body) {
    if (method === 'POST' && table === TABLES.PAYOUTS) {
      const row = { id: `recPayout${db.payouts.length + 1}`, fields: body.fields }
      db.payouts.push(row)
      for (const id of body.fields[PAYOUT.ITEMS]) {
        const f = db.items.get(id).fields
        f[ITEM.PAYOUTS] = [...(f[ITEM.PAYOUTS] || []), row.id]
      }
      return row
    }
    assert.ok(method === 'PATCH' && table === TABLES.ITEMS, `unexpected ${method} ${table}`)
    assert.ok(body.records.length <= 10, 'Airtable takes 10 records per write')
    for (const r of body.records) Object.assign(db.items.get(r.id).fields, r.fields)
    return { records: body.records }
  }

  db.fetch = async (urlStr, { method = 'GET', body } = {}) => {
    await new Promise(r => setImmediate(r))
    const u = new URL(urlStr)
    const [, , base, table] = u.pathname.split('/')
    assert.equal(base, S2S_BASE_ID)
    db.calls.push(`${method} ${table}`)
    const key = `${method} ${table}`
    seen[key] = (seen[key] || 0) + 1
    const how = db.fail(method, table, seen[key])
    if (how === 'refuse') return answer(422, { error: { message: 'Airtable said no' } })
    if (method === 'GET') {
      if (how === 'lost') throw new Error('Load failed')
      assert.equal(u.searchParams.get('returnFieldsByFieldId'), 'true')
      const all = [...db.items.values()]
      const start = Number(u.searchParams.get('offset') || 0)
      const wanted = u.searchParams.getAll('fields[]')
      const records = all.slice(start, start + 100).map(r => ({
        id: r.id, fields: Object.fromEntries(Object.entries(r.fields).filter(([k]) => wanted.includes(k))),
      }))
      return answer(200, { records, ...(start + 100 < all.length ? { offset: String(start + 100) } : {}) })
    }
    const saved = write(method, table, JSON.parse(body))
    if (how === 'lost') throw new Error('Load failed')
    return answer(200, saved)
  }
  db.count = (call) => db.calls.filter(c => c === call).length
  db.statuses = () => [...db.items.values()].map(i => i.fields[ITEM.STATUS])
  return db
}

const CREATE = `POST ${TABLES.PAYOUTS}`
const MARK = `PATCH ${TABLES.ITEMS}`
const recorderFor = (db) => createPayoutRecorder(createApi(db.fetch))
const plan = (ids, over = {}) => ({
  ownerId: OWNER, ownerName: 'Sam', items: ids.map(id => ({ id, payout: 10 })),
  amount: ids.length * 10, date: '2027-01-15', method: 'Venmo', note: '', ...over,
})
const unpaidIn = (db) => [...db.items.values()].filter(isOwed).map(i => i.id)

test('saves one row linked to the seller and items, then marks the items Paid out', async () => {
  const db = fakeAirtable([item('a'), item('b'), item('c')])
  const res = await recorderFor(db).recordPayout(plan(['a', 'b'], { note: 'For the lamp' }))
  assert.equal(res.status, 'done')
  assert.deepEqual(db.payouts.map(p => p.fields), [{
    [PAYOUT.TITLE]: 'Sam Jan 15', [PAYOUT.OWNER]: [OWNER], [PAYOUT.ITEMS]: ['a', 'b'], [PAYOUT.AMOUNT]: 20,
    [PAYOUT.PAID_DATE]: '2027-01-15', [PAYOUT.METHOD]: 'Venmo', [PAYOUT.NOTES]: 'For the lamp',
  }])
  assert.deepEqual(db.statuses(), ['Paid out', 'Paid out', 'Sold'])
  assert.deepEqual(unpaidIn(db), ['c'])
  assert.equal(db.calls[0], `GET ${TABLES.ITEMS}`, 'reads Airtable before writing')
  const notice = payoutNotice(res, { what: '$20 to Sam', items: [item('a')] })
  assert.deepEqual(notice, { tone: 'good', text: 'Payout recorded: $20 to Sam. 2 items marked Paid out.', list: [] })
})

test('more than ten items and more than one page of items', async () => {
  const ids = Array.from({ length: 23 }, (_, i) => `n${i}`)
  const others = Array.from({ length: 100 }, (_, i) => item(`other${i}`, { [ITEM.STATUS]: 'Listed' }))
  const db = fakeAirtable([...others, ...ids.map(id => item(id))])
  assert.equal((await recorderFor(db).recordPayout(plan(ids))).status, 'done')
  assert.equal(db.count(MARK), 3)
  assert.equal(db.payouts.length, 1)
  assert.deepEqual(unpaidIn(db), [])
})

test('double tap makes one payout, and both taps get the same answer', async () => {
  const db = fakeAirtable([item('a'), item('b')])
  const { recordPayout } = recorderFor(db)
  const [one, two] = await Promise.all([recordPayout(plan(['a', 'b'])), recordPayout(plan(['a', 'b']))])
  assert.equal(one, two)
  assert.equal(one.status, 'done')
  assert.equal(db.count(CREATE), 1)
})

test('a tap after the save finished is refused', async () => {
  const db = fakeAirtable([item('a')])
  const { recordPayout } = recorderFor(db)
  await recordPayout(plan(['a']))
  const again = await recordPayout(plan(['a']))
  assert.deepEqual(again, { status: 'blocked', problems: [{ id: 'a', reason: 'is already in a payout' }] })
  assert.equal(db.payouts.length, 1)
})

test('a different payout waits while one is saving', async () => {
  const db = fakeAirtable([item('a'), item('b')])
  const { recordPayout, finishPayout } = recorderFor(db)
  const first = recordPayout(plan(['a']))
  assert.equal((await recordPayout(plan(['b']))).status, 'busy')
  assert.equal((await finishPayout('recPayout1')).status, 'busy')
  assert.equal((await first).status, 'done')
  assert.equal((await recordPayout(plan(['b']))).status, 'done')
})

test('nothing saves when an item changed since the page loaded', async () => {
  const cases = [
    [{ [ITEM.PAYOUTS]: ['recOld'] }, 'is already in a payout'],
    [{ [ITEM.STATUS]: 'Paid out' }, 'is now marked Paid out'],
    [{ [ITEM.STATUS]: 'Returned' }, 'is now marked Returned'],
    [{ [ITEM.OWNER]: ['recOwnerB'] }, 'now has a different owner'],
    [{ [ITEM.OWNER_PAYOUT]: undefined }, 'has no sale price'],
    [{ [ITEM.OWNER_PAYOUT]: 8.5 }, 'now pays $8.50, not $10'],
  ]
  for (const [change, reason] of cases) {
    const db = fakeAirtable([item('a'), item('b', change)])
    const res = await recorderFor(db).recordPayout(plan(['a', 'b']))
    assert.deepEqual(res, { status: 'blocked', problems: [{ id: 'b', reason }] })
    assert.equal(db.payouts.length, 0, reason)
    assert.equal(db.statuses()[0], 'Sold')
  }
  const gone = await recorderFor(fakeAirtable([item('a')])).recordPayout(plan(['a', 'b']))
  assert.deepEqual(gone.problems, [{ id: 'b', reason: 'is no longer in Airtable' }])
  assert.match(payoutNotice(gone, { what: '', items: [item('b')] }).list[0], /^Item b is no longer/)
})

test('Airtable refuses the payout: nothing saved, and trying again works', async () => {
  const db = fakeAirtable([item('a')])
  db.fail = (m, t, n) => (m === 'POST' && n === 1 ? 'refuse' : undefined)
  const { recordPayout } = recorderFor(db)
  assert.deepEqual(await recordPayout(plan(['a'])), { status: 'not_saved', error: 'Airtable said no' })
  assert.deepEqual([db.payouts.length, db.statuses()], [0, ['Sold']])
  assert.equal((await recordPayout(plan(['a']))).status, 'done')
  assert.equal(db.payouts.length, 1)
})

test('the first read fails: nothing is written', async () => {
  const db = fakeAirtable([item('a')])
  db.fail = (m) => (m === 'GET' ? 'lost' : undefined)
  assert.equal((await recorderFor(db).recordPayout(plan(['a']))).status, 'not_saved')
  assert.deepEqual(db.calls, [`GET ${TABLES.ITEMS}`])
})

test('the payout saves but its answer is lost: it carries on without a second row', async () => {
  const db = fakeAirtable([item('a'), item('b')])
  db.fail = (m) => (m === 'POST' ? 'lost' : undefined)
  const res = await recorderFor(db).recordPayout(plan(['a', 'b']))
  assert.equal(res.status, 'done')
  assert.equal(db.payouts.length, 1)
  assert.deepEqual(unpaidIn(db), [])
})

test('the connection drops completely: it says it cannot tell, and a retry cannot pay twice', async () => {
  const db = fakeAirtable([item('a')])
  let down = false
  db.fail = (m) => {
    if (m === 'POST') down = true
    return down ? 'lost' : undefined
  }
  const { recordPayout, finishPayout } = recorderFor(db)
  const res = await recordPayout(plan(['a']))
  assert.equal(res.status, 'unknown')
  assert.match(payoutNotice(res, { what: '', items: [] }).text, /can't tell whether the payout saved/)
  db.fail = () => undefined
  assert.equal((await recordPayout(plan(['a']))).status, 'blocked')
  assert.equal((await finishPayout('recPayout1')).status, 'done')
  assert.equal(db.payouts.length, 1)
  assert.deepEqual(db.statuses(), ['Paid out'])
})

test('marking fails partway: says what saved, then finishing adds no second payout', async () => {
  const ids = Array.from({ length: 12 }, (_, i) => `n${i}`)
  const db = fakeAirtable(ids.map(id => item(id)))
  db.fail = (m, t, n) => (m === 'PATCH' && n === 2 ? 'refuse' : undefined)
  const { recordPayout, finishPayout } = recorderFor(db)

  const res = await recordPayout(plan(ids))
  assert.equal(res.status, 'partial')
  assert.deepEqual(res.left, ['n10', 'n11'])
  const notice = payoutNotice(res, { what: '$120 to Sam', items: ids.map(id => item(id)) })
  assert.equal(notice.tone, 'bad')
  assert.match(notice.text, /The payout is saved: \$120 to Sam\. 10 of 12 items marked Paid out \(Airtable said no\)/)
  assert.deepEqual(notice.list, ['Item n10 is not marked Paid out yet.', 'Item n11 is not marked Paid out yet.'])

  // What the page shows next, even after a reload: nothing to pay, one payout to finish.
  const items = [...db.items.values()]
  assert.deepEqual(unpaidIn(db), [])
  const [open] = unfinishedPayouts(items, db.payouts)
  assert.deepEqual([open.id, open.payout.fields[PAYOUT.AMOUNT], open.items.map(i => i.id)], ['recPayout1', 120, ['n10', 'n11']])
  assert.equal((await recordPayout(plan(['n10', 'n11']))).status, 'blocked')

  assert.deepEqual((await finishPayout(open.id)).ids, ['n10', 'n11'])
  assert.equal(db.payouts.length, 1)
  assert.deepEqual(unfinishedPayouts([...db.items.values()], db.payouts), [])
  assert.match(payoutNotice(await finishPayout(open.id), { what: '', items: [] }).text, /^Nothing left to finish/)
})

test('marking answers get lost: it checks Airtable instead of guessing', async () => {
  const db = fakeAirtable([item('a')])
  db.fail = (m) => (m === 'PATCH' ? 'lost' : undefined)
  assert.equal((await recorderFor(db).recordPayout(plan(['a']))).status, 'done')

  const cut = fakeAirtable([item('a')])
  cut.fail = (m, t, n) => (m === 'PATCH' || (m === 'GET' && n === 2) ? 'lost' : undefined)
  const res = await recorderFor(cut).recordPayout(plan(['a']))
  assert.equal(res.status, 'unsure')
  assert.match(payoutNotice(res, { what: '$10 to Sam', items: [] }).text, /The payout is saved: \$10 to Sam/)
})

test('the same item paid from two devices at once is called out', async () => {
  const db = fakeAirtable([item('a')])
  const both = await Promise.all([recorderFor(db).recordPayout(plan(['a'])), recorderFor(db).recordPayout(plan(['a']))])
  assert.ok(both.some(r => r.twice?.includes('a')))
  const notice = payoutNotice(both.find(r => r.twice?.length), { what: '$10 to Sam', items: [item('a')] })
  assert.deepEqual([notice.tone, notice.list], ['bad', ['Item a is linked to more than one payout. Check it in Airtable.']])
})

test('only sold items with no payout are owed, and totals add up in cents', () => {
  const list = [
    item('sold', { [ITEM.OWNER_PAYOUT]: 0.1 }), item('sold2', { [ITEM.OWNER_PAYOUT]: 0.2 }),
    item('linked', { [ITEM.PAYOUTS]: ['recP'] }), item('paid', { [ITEM.STATUS]: 'Paid out' }), item('listed', { [ITEM.STATUS]: 'Listed' }),
  ]
  assert.deepEqual(list.filter(isOwed).map(i => i.id), ['sold', 'sold2'])
  assert.equal(payoutTotal(list.filter(isOwed)), 0.3)
  assert.deepEqual(unfinishedPayouts(list, []).map(u => [u.id, u.payout]), [['recP', undefined]])
})

test("his own sold items are not owed, only the seller's are", () => {
  const own = { [ITEM.OWNER]: [OWN_CONSIGNOR_ID] }
  const list = [
    item('own1', { ...own, [ITEM.OWNER_PAYOUT]: 40 }), item('seller1', { [ITEM.OWNER_PAYOUT]: 12.5 }),
    item('own2', { ...own, [ITEM.OWNER_PAYOUT]: 8 }), item('seller2', { [ITEM.OWNER_PAYOUT]: 7.25 }), item('nobody', { [ITEM.OWNER]: [] }),
  ]
  const owed = list.filter(isOwed)
  assert.deepEqual(owed.map(i => i.id), ['seller1', 'seller2', 'nobody'])
  assert.equal(payoutTotal(owed), 29.75)
})

test('validatePayout', () => {
  const ok = { items: [item('a')], amount: '$1,020.50', date: '2027-01-15', method: 'Cash', note: ' hi ' }
  assert.deepEqual(validatePayout(ok, now), { ok: true, amount: 1020.5, date: '2027-01-15', method: 'Cash', note: 'hi' })
  for (const bad of [
    { items: [] }, { amount: '' }, { amount: '0' }, { amount: '-5' }, { amount: '0.001' }, { amount: '100000.01' }, { amount: 'abc' },
    { date: '' }, { date: '2027-02-30' }, { date: '2027-01-16' }, { method: '' }, { method: 'IOU' },
  ]) assert.equal(validatePayout({ ...ok, ...bad }, now).ok, false, JSON.stringify(bad))
  assert.equal(validatePayout({ ...ok, date: '2027-01-16' }, now).error, 'Payment date cannot be in the future')
})

test('payoutTitle does not shift the day', () => {
  assert.equal(payoutTitle('Sam', '2026-12-01'), 'Sam Dec 1')
  assert.equal(payoutTitle('', '2026-12-31'), 'Payout Dec 31')
})
