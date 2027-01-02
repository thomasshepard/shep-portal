// The same month's rent must go out once, whichever way the lease is billed, and
// a charge that isn't the same rent must still go out.
// Runs the real preview and send code against the fakes in support/rentHarness.mjs.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { buildPreview } from '../supabase/functions/_shared/rentPreview.js'
import { LI, sendRentInvoices } from '../supabase/functions/_shared/rentSend.js'
import { rec, FakeAirtable, FakeStripe } from './support/rentHarness.mjs'

const TODAY = '2026-12-15'
const LEASE = 'recLeaseA:2026-12-24' // $1,100, due the 24th, billed from the lease
const live = i => i.status !== 'void'

const scheduleRow = (id, fields = {}) => rec(id, {
  Name: id, Active: true, Lease: ['recLeaseA'], Payer: ['recPayer1'], 'Share Type': 'Full', 'Due Day': 24, ...fields,
})
const half = (id, payer, fields = {}) => scheduleRow(id, { Payer: [payer], 'Share Type': 'Percent', 'Share Value': 50, ...fields })

function world(mutate) {
  const data = {
    schedule: [],
    leases: [rec('recLeaseA', {
      Status: 'Open', 'Billing On': true, 'Start Date': '2026-06-24', 'End Date': '2027-06-23', 'Rent Amount': 1100,
      Property: ['recUnitA'], 'Tenant Management': ['recPayer1'], 'Lease Invoice Line Item': ['recLineA'],
    })],
    lineItems: [rec('recLineA', { Name: 'Rent', 'Line Item Total': 1100 })],
    tenants: [
      rec('recPayer1', { Name: 'Payer 1', Email: 'one@example.com' }),
      rec('recPayer2', { Name: 'Payer 2', Email: 'two@example.com' }),
    ],
    units: [rec('recUnitA', { Property: ['recPropA'], 'Grace Period Days': 5, 'Late Fee Amount': 55, 'Late Fee Cap Percent': 0.1 })],
    properties: [rec('recPropA', { Address: '1 First St', 'Stripe Account': 'East Meadow Properties' })],
    invoices: [],
  }
  mutate?.(data)
  const S = new FakeStripe('east_meadow')
  // Real Stripe refuses a repeated key whose details changed. The fake doesn't.
  const create = S.invoices.create
  const seen = new Map()
  S.invoices.create = async (params, opts) => {
    const before = seen.get(opts.idempotencyKey)
    if (before && before !== JSON.stringify(params)) throw new Error('Keys for idempotent requests can only be used with the same parameters')
    seen.set(opts.idempotencyKey, JSON.stringify(params))
    return create(params, opts)
  }
  return { at: new FakeAirtable(data), S }
}

const show = (w, today = TODAY) => buildPreview(w.at.snapshot(), today).rows
const send = (w, runKeys, { today = TODAY, data = w.at.snapshot(), accept = [] } = {}) => sendRentInvoices({
  runKeys, acceptedWarnings: accept, data, today, nowMs: () => Date.parse(`${today}T15:00:00Z`),
  deps: {
    stripeFor: account => w.accounts?.[account] ?? w.S,
    createRecord: (t, f) => w.at.createRecord(t, f),
    updateRecord: (t, id, f) => w.at.updateRecord(t, id, f),
    invoicesBetween: (from, to) => w.at.invoicesBetween(from, to),
  },
})
const sendAll = async (w, opts = {}) => {
  const keys = show(w, opts.today).filter(r => !r.problems.length).map(r => r.runKey)
  return keys.length ? (await send(w, keys, opts)).results : []
}
const billed = w => w.S.allInvoices().filter(live).reduce((s, i) => s + i.total, 0)
const seen = row => row.warnings.map(x => x.key)
const add = (w, ...rows) => w.at.data.schedule.push(...rows)
const turnOff = (w, id) => { w.at.data.schedule.find(r => r.id === id).fields.Active = false }

describe('the same rent never goes out twice', () => {
  test('lease billed first, then a billing row is added for the same due day', async () => {
    const w = world()
    await sendAll(w)
    assert.equal(billed(w), 110000)
    add(w, scheduleRow('recRow1'))
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test('billing row first, then it is switched off and the lease takes over', async () => {
    const w = world(d => d.schedule.push(scheduleRow('recRow1')))
    await sendAll(w)
    turnOff(w, 'recRow1')
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test('a billing row replaced by a new one for the same due day', async () => {
    const w = world(d => d.schedule.push(scheduleRow('recRow1')))
    await sendAll(w)
    turnOff(w, 'recRow1')
    add(w, scheduleRow('recRow2'))
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test('lease billed in full, then split between two payers', async () => {
    const w = world()
    await sendAll(w)
    add(w, half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2'))
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test('due day moved after the invoice went out: shown with a warning, not sent without it', async () => {
    const w = world(d => d.schedule.push(scheduleRow('recRow1')))
    await sendAll(w)
    w.at.data.schedule[0].fields['Due Day'] = 25
    const [row] = show(w)
    assert.match(row.warnings[0].text, /Rent due 2026-12-24 for \$1,100\.00 already went out/)
    const [r] = (await send(w, [row.runKey])).results
    assert.equal(r.ok, false)
    assert.match(r.error, /already went out/)
    assert.equal(billed(w), 110000)
    // He looked, and it is a real second charge.
    assert.equal((await send(w, [row.runKey], { accept: seen(row) })).results[0].ok, true)
    assert.equal(billed(w), 220000)
  })

  test('full rent billed from the lease, then a payment plan inside the same month: each part warns', async () => {
    const w = world()
    await sendAll(w)
    add(w, half('recRow1', 'recPayer1', { 'Due Day': 20 }), half('recRow2', 'recPayer1', { 'Due Day': 1 }))
    const rows = show(w, '2026-12-22').concat(show(w, '2026-12-16'))
    assert.deepEqual([...new Set(rows.map(r => r.dueDate))].sort(), ['2026-12-20', '2027-01-01'])
    for (const r of rows) assert.equal(r.warnings.length, 1, r.dueDate)
    await sendAll(w, { today: '2026-12-22' })
    assert.equal(billed(w), 110000)
  })

  test('only one of two shares went out, then the lease takes over: blocked, and it says why', async () => {
    const w = world(d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2')))
    await send(w, ['recRow1:2026-12-24'])
    turnOff(w, 'recRow1')
    turnOff(w, 'recRow2')
    const [row] = show(w)
    assert.match(row.problems.join(), /\$550\.00 of the rent due 2026-12-24 already went out/)
    await send(w, [row.runKey])
    assert.equal(billed(w), 55000)
  })

  test('a hand-typed row with no amount or no Kind: shown with a question, neither hidden nor sent', async () => {
    for (const extra of [{ Kind: 'Rent' }, { 'Amount Due': 1100 }, {}]) {
      const w = world(d => d.invoices.push(rec('recHand', { Status: 'open', 'Due Date': '2026-12-24', 'Lease Agreements': ['recLeaseA'], ...extra })))
      assert.match(show(w)[0].warnings[0].text, /can't tell whether it was this rent/)
      await sendAll(w)
      assert.equal(billed(w), 0)
    }
  })

  test('one Full row sent, then edited into two halves: the second half stays home', async () => {
    const w = world(d => d.schedule.push(scheduleRow('recRow1')))
    await sendAll(w)
    Object.assign(w.at.data.schedule[0].fields, { 'Share Type': 'Percent', 'Share Value': 50 })
    add(w, half('recRow2', 'recPayer2'))
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test('one Full row sent, then edited into a payment plan: the later part warns', async () => {
    const w = world(d => d.schedule.push(scheduleRow('recRow1')))
    await sendAll(w)
    Object.assign(w.at.data.schedule[0].fields, { 'Share Type': 'Percent', 'Share Value': 50 })
    add(w, half('recRow2', 'recPayer1', { 'Due Day': 8 }))
    const [row] = show(w, '2026-12-30')
    assert.match(row.warnings[0].text, /Rent due 2026-12-24 for \$1,100\.00 already went out/)
    await sendAll(w, { today: '2026-12-30' })
    assert.equal(billed(w), 110000)
  })

  test('shares changed after one went out: too much is blocked, too little is asked about', async () => {
    for (const [mine, theirs, check] of [
      [25, 75, r => assert.match(r.problems.join(), /more than the \$1,100\.00 rent/)],
      [75, 25, r => assert.match(r.warnings[0].text, /\$550\.00 .* already went out and \$275\.00 is waiting, but \$1,100\.00 is due that day/)],
    ]) {
      const w = world(d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2')))
      await send(w, ['recRow1:2026-12-24'])
      w.at.data.schedule[0].fields['Share Value'] = mine
      w.at.data.schedule[1].fields['Share Value'] = theirs
      check(show(w)[0])
      await sendAll(w)
      assert.equal(billed(w), 55000)
    }
  })

  test('a paid-for payer is swapped for a new one: both rows still waiting ask first', async () => {
    const w = world(d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2')))
    await send(w, ['recRow1:2026-12-24'])
    turnOff(w, 'recRow1')
    w.at.data.tenants.push(rec('recPayer3', { Name: 'Payer 3', Email: 'three@example.com' }))
    add(w, half('recRow3', 'recPayer3'))
    for (const r of show(w)) assert.match(r.warnings[0].text, /Check who still owes what/)
    await sendAll(w)
    assert.equal(billed(w), 55000)
  })

  for (const status of ['open', 'processing', 'paid', 'failed', 'Past Due', 'refunded', 'disputed', 'uncollectible']) {
    test(`an earlier ${status} invoice counts as billed`, async () => {
      const w = world()
      await sendAll(w)
      w.at.invoice(LEASE).fields.Status = status
      add(w, scheduleRow('recRow1'))
      assert.equal(show(w).length, 0)
    })
  }
})

describe('retries and sends at the same time', () => {
  test('accepting one warning does not accept another that came up since', async () => {
    const w = world(d => {
      d.schedule.push(scheduleRow('recRow1'))
      d.invoices.push(rec('recMove', { Kind: 'Move-in', Status: 'paid', 'Due Date': '2026-12-01', 'Amount Due': 2200, 'Lease Agreements': ['recLeaseA'] }))
    })
    const accept = seen(show(w)[0])
    assert.equal(accept.length, 1)
    w.at.data.invoices.push(rec('recNew', { Kind: 'Rent', Status: 'open', 'Run Key': 'recLeaseA:2026-12-23', 'Due Date': '2026-12-23', 'Amount Due': 1100, 'Lease Agreements': ['recLeaseA'], 'Stripe Invoice ID': 'in_x' }))
    const [r] = (await send(w, ['recRow1:2026-12-24'], { accept })).results
    assert.match(r.error, /Rent due 2026-12-23/)
    assert.equal(billed(w), 0)
  })

  test('a leftover draft is picked up again in one tab while another sends over its warning: not both', async () => {
    const w = world()
    const real = w.S.customers.list
    w.S.customers.list = async () => { throw new Error('Stripe 500') }
    await sendAll(w)
    w.S.customers.list = real
    const before = w.at.snapshot()
    add(w, scheduleRow('recRow1'))
    const accept = seen(show(w)[0])
    await Promise.all([send(w, [LEASE], { data: before }), send(w, ['recRow1:2026-12-24'], { accept })])
    assert.ok(billed(w) <= 110000, String(billed(w)))
    // And one after the other, in the order that used to slip through.
    assert.equal((await send(w, ['recRow1:2026-12-24'], { accept })).results[0].ok, false)
    assert.ok(billed(w) <= 110000)
  })

  test('a resumed send writes the amount and payer it is about to bill', async () => {
    const w = world()
    const real = w.S.customers.list
    w.S.customers.list = async () => { throw new Error('Stripe 500') }
    await sendAll(w)
    w.S.customers.list = real
    w.at.data.leases[0].fields['Rent Amount'] = 1200
    await sendAll(w)
    assert.equal(billed(w), 120000)
    assert.equal(w.at.data.invoices[0].fields['Amount Due'], 1200)
    assert.equal(w.at.data.invoices[0].fields['Failure Reason'], '')
  })

  test('a resumed row keeps its old amount until Stripe has the new one', async () => {
    const w = world()
    const real = w.S.customers.list
    w.S.customers.list = async () => { throw new Error('Stripe 500') }
    await sendAll(w)
    w.at.data.leases[0].fields['Rent Amount'] = 1200
    await sendAll(w)
    assert.equal(w.at.data.invoices[0].fields['Amount Due'], 1100)
    w.S.customers.list = real
  })

  test('the payer changed after a send broke partway: the old draft is not used for the new payer', async () => {
    const w = world(d => d.schedule.push(scheduleRow('recRow1')))
    const real = w.S.invoiceItems.create
    w.S.invoiceItems.create = async () => { throw new Error('network dropped') }
    await sendAll(w)
    w.S.invoiceItems.create = real
    w.at.data.schedule[0].fields.Payer = ['recPayer2']
    const [r] = await sendAll(w)
    assert.equal(r.ok, false)
    assert.match(r.error, /for another customer\. Nothing was sent/)
    assert.equal(billed(w), 0)
  })

  test('a leftover draft is deleted in Stripe, then sent again the same day: twice over', async () => {
    const w = world()
    const real = w.S.invoiceItems.create
    for (let i = 0; i < 2; i++) {
      w.S.invoiceItems.create = async () => { throw new Error('network dropped') }
      await sendAll(w)
      w.S.invoices_.clear()
    }
    w.S.invoiceItems.create = real
    assert.equal((await sendAll(w))[0].ok, true)
    assert.equal(w.S.allInvoices().length, 1)
    assert.equal(billed(w), 110000)
  })

  test('a draft with the wrong total is never sent, and another way of billing it is stopped', async () => {
    const w = world()
    const real = w.S.invoices.retrieve
    w.S.invoices.retrieve = async id => ({ ...(await real(id)), total: 55000 })
    assert.match((await sendAll(w))[0].error, /check it in Stripe before sending/)
    assert.ok(!w.S.calls.includes('invoices.finalizeInvoice'))
    add(w, scheduleRow('recRow1'))
    assert.equal(show(w).length, 0)
  })

  test('Stripe already holds a finalized invoice for another amount: not reported as sent', async () => {
    const w = world()
    await sendAll(w)
    w.at.data.invoices = []
    w.at.data.leases[0].fields['Rent Amount'] = 1200
    const [r] = await sendAll(w)
    assert.equal(r.ok, false)
    assert.match(r.error, /Stripe already has an invoice for this rent .* open, \$1,100\.00/)
  })

  test('the list was loaded before the other invoice went out: the last check stops it', async () => {
    const w = world(d => d.schedule.push(scheduleRow('recRow1')))
    const stale = w.at.snapshot()
    turnOff(w, 'recRow1')
    await sendAll(w)
    const [r] = (await send(w, ['recRow1:2026-12-24'], { data: stale })).results
    assert.equal(r.ok, false)
    assert.equal(billed(w), 110000)
    // The row it made on the way is closed, and doesn't get in the way later.
    assert.equal(w.at.invoice('recRow1:2026-12-24').fields.Status, 'void')
    assert.deepEqual(show(w, '2027-01-15').map(x => [x.runKey, x.warnings.length]), [['recLeaseA:2027-01-24', 0]])
  })

  test('lease and billing row sent at the same moment: never both, and a new try works', async () => {
    const w = world()
    const before = w.at.snapshot()
    add(w, scheduleRow('recRow1'))
    await Promise.all([send(w, [LEASE], { data: before }), send(w, ['recRow1:2026-12-24'])])
    assert.ok(billed(w) <= 110000)
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test('the same key sent twice at the same moment: one invoice', async () => {
    const w = world()
    w.S.searchIndexLags = true
    await Promise.all([send(w, [LEASE]), send(w, [LEASE])])
    assert.ok(w.S.allInvoices().length <= 1)
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test('a send that failed before Stripe answered is finished by a plain retry', async () => {
    const w = world()
    const real = w.S.customers.list
    w.S.customers.list = async () => { throw new Error('Stripe 500') }
    await sendAll(w)
    w.S.customers.list = real
    assert.equal(show(w)[0].warnings.length, 0)
    await sendAll(w)
    assert.equal(billed(w), 110000)
    assert.equal(w.at.data.invoices.length, 1)
  })

  test('a send that stopped partway, then a billing row is added: it warns about the leftover', async () => {
    const w = world()
    const real = w.S.invoiceItems.create
    w.S.invoiceItems.create = async () => { throw new Error('network dropped') }
    await sendAll(w)
    w.S.invoiceItems.create = real
    add(w, scheduleRow('recRow1'))
    const [row] = show(w)
    assert.match(row.warnings[0].text, /stopped partway\. Check Stripe/)
    assert.equal((await send(w, [row.runKey])).results[0].ok, false)
    assert.equal((await send(w, [row.runKey], { accept: seen(row) })).results[0].ok, true)
  })

  test('if the last check cannot be read, nothing is sent, and the retry works', async () => {
    const w = world()
    const real = w.at.invoicesBetween
    w.at.invoicesBetween = async () => { throw new Error('Airtable down') }
    assert.match((await sendAll(w))[0].error, /nothing was sent/)
    assert.equal(w.S.calls.length, 0)
    w.at.invoicesBetween = real
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })
})

describe('rent that should go out still does', () => {
  test('voided in Airtable but still open in Stripe: stops, from the lease or from a billing row', async () => {
    for (const viaRow of [false, true]) {
      const w = world()
      await sendAll(w)
      w.at.invoice(LEASE).fields.Status = 'void'
      w.S.searchIndexLags = true
      if (viaRow) add(w, scheduleRow('recRow1'))
      const [r] = await sendAll(w)
      assert.match(r.error, /Stripe shows it as open. Void it in Stripe first/)
      assert.equal(billed(w), 110000)
    }
  })

  test('one payer on two rows with different amounts: replacing the sent one does not lose the other', async () => {
    const fixed = (id, amount) => scheduleRow(id, { 'Share Type': 'Fixed', 'Share Value': amount })
    const w = world(d => d.schedule.push(fixed('recRow1', 800), fixed('recRow2', 300)))
    await send(w, ['recRow1:2026-12-24'])
    turnOff(w, 'recRow1')
    add(w, fixed('recRow3', 800))
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test('a voided invoice can be billed again the same day, from the lease or a billing row', async () => {
    for (const viaRow of [false, true]) {
      const w = world()
      await sendAll(w)
      w.S.voided(w.at.invoice(LEASE).fields['Stripe Invoice ID'])
      w.at.invoice(LEASE).fields.Status = 'void'
      if (viaRow) add(w, scheduleRow('recRow1'))
      const [r] = await sendAll(w)
      assert.equal(r.ok, true, r.error)
      assert.equal(billed(w), 110000)
    }
  })

  test('voided twice, billed a third time', async () => {
    const w = world()
    for (let i = 0; i < 2; i++) {
      await sendAll(w)
      const row = w.at.data.invoices.find(r => r.fields.Status !== 'void')
      w.S.voided(row.fields['Stripe Invoice ID'])
      row.fields.Status = 'void'
    }
    assert.equal((await sendAll(w))[0].ok, true)
    assert.equal(billed(w), 110000)
  })

  test('two payers each get their half, in one send or days apart', async () => {
    const rows = d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2'))
    const together = world(rows)
    await sendAll(together)
    assert.equal(billed(together), 110000)
    const apart = world(rows)
    await send(apart, ['recRow1:2026-12-24'])
    await sendAll(apart, { today: '2026-12-18' })
    assert.equal(billed(apart), 110000)
    assert.equal(new Set(apart.S.allInvoices().map(i => i.customer)).size, 2)
  })

  test("one payer's row is replaced after it went out: the other payer's half still goes", async () => {
    const w = world(d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2')))
    await send(w, ['recRow1:2026-12-24'])
    turnOff(w, 'recRow1')
    add(w, half('recRow3', 'recPayer1'))
    const rows = Object.fromEntries(show(w).map(r => [r.payerId, [r.problems.length, r.warnings.length]]))
    assert.deepEqual(rows, { recPayer1: [0, 1], recPayer2: [0, 0] })
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test("one payer's row is replaced with another due day: the other payer's half is still shown, and can go", async () => {
    const w = world(d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2')))
    await send(w, ['recRow1:2026-12-24'])
    turnOff(w, 'recRow1')
    add(w, half('recRow3', 'recPayer1', { 'Due Day': 8 }))
    const row = show(w).find(r => r.scheduleId === 'recRow2')
    assert.deepEqual(row.problems, [])
    await send(w, [row.runKey], { accept: seen(row) })
    assert.equal(billed(w), 110000)
  })

  test('one payer on both halves, the sent one replaced: the rest is still shown', async () => {
    const w = world(d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer1')))
    await send(w, ['recRow1:2026-12-24'])
    turnOff(w, 'recRow1')
    add(w, half('recRow3', 'recPayer1'))
    const rows = show(w)
    assert.equal(rows.length, 2)
    for (const row of rows) assert.match(row.warnings[0].text, /Check that this isn't the same one again/)
    await send(w, [rows[0].runKey], { accept: seen(rows[0]) })
    assert.equal(billed(w), 110000)
    // With the month full, the other one has nothing left to bill.
    assert.equal(show(w).length, 0)
  })

  test('a three-way split that loses cents: every share goes out, and replacing one never hides another', async () => {
    const third = (id, n) => half(id, `recPayer${n}`, { 'Share Value': 100 / 3 })
    const w = world(d => {
      d.tenants.push(rec('recPayer3', { Name: 'Payer 3', Email: 'three@example.com' }))
      d.schedule.push(third('recRow1', 1), third('recRow2', 2), third('recRow3', 3))
    })
    await send(w, ['recRow1:2026-12-24'])
    turnOff(w, 'recRow1')
    w.at.data.schedule.splice(1, 0, third('recRow4', 1))
    await sendAll(w)
    assert.equal(w.S.allInvoices().length, 3)
    assert.ok(Math.abs(billed(w) - 110000) <= 3, String(billed(w)))
  })

  test("one payer refunded and billed again: the other payer's half is still shown", async () => {
    const w = world(d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2')))
    await send(w, ['recRow1:2026-12-24'])
    w.at.data.invoices[0].fields.Status = 'refunded'
    turnOff(w, 'recRow1')
    add(w, half('recRow3', 'recPayer1'))
    const again = show(w).find(r => r.scheduleId === 'recRow3')
    await send(w, [again.runKey], { accept: seen(again) })
    const left = show(w)
    assert.deepEqual(left.map(r => r.scheduleId), ['recRow2'])
    assert.match(left[0].problems.join(), /bill more than the \$1,100\.00 rent/)
  })

  test("two Airtable rows for one Stripe invoice count once: the other payer's half still goes", async () => {
    const w = world(d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2')))
    await send(w, ['recRow1:2026-12-24'])
    w.at.data.invoices.push(rec('recTwin', { ...w.at.data.invoices[0].fields }))
    const [row] = show(w)
    assert.deepEqual([row.scheduleId, row.problems, row.warnings], ['recRow2', [], []])
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  test('a deleted draft whose retry also died: the third try still goes out', async () => {
    const w = world()
    // Try 1 dies after its items are in Stripe, and that draft is deleted there.
    const save = w.at.updateRecord.bind(w.at)
    w.at.updateRecord = async (t, id, f) => { if (f[LI.stripeInvoiceId]) throw new Error('Airtable down'); return save(t, id, f) }
    await sendAll(w)
    w.at.updateRecord = save
    w.S.invoices_.clear()
    // Try 2 dies before its items.
    const real = w.S.invoiceItems.create
    w.S.invoiceItems.create = async () => { throw new Error('network dropped') }
    await sendAll(w)
    w.S.invoiceItems.create = real
    const [r] = await sendAll(w)
    assert.equal(r.ok, true, r.error)
    assert.equal(billed(w), 110000)
  })

  test('sent from the wrong Stripe account, voided there, then sent from the right one', async () => {
    const w = world()
    const right = new FakeStripe('shepard_holdings')
    w.accounts = { east_meadow: w.S, shepard_holdings: right }
    await sendAll(w)
    w.at.data.properties[0].fields['Stripe Account'] = 'Shepard Holdings'
    w.at.invoice(LEASE).fields.Status = 'void'
    const [r] = await sendAll(w)
    assert.match(r.error, /Stripe shows it as open\. Void it in Stripe first/)
    assert.equal(right.allInvoices().length, 0)
    w.S.voided(w.at.data.invoices[0].fields['Stripe Invoice ID'])
    assert.equal((await sendAll(w))[0].ok, true)
    assert.equal(billed(w), 0)
    assert.equal(right.allInvoices()[0].total, 110000)
  })

  test('voided only in Airtable, then the due day moves: still stops', async () => {
    const w = world(d => d.schedule.push(scheduleRow('recRow1')))
    await sendAll(w)
    w.at.data.invoices[0].fields.Status = 'void'
    w.at.data.schedule[0].fields['Due Day'] = 25
    const [r] = await sendAll(w)
    assert.match(r.error, /due 2026-12-24 .* is void, but Stripe shows it as open/)
    assert.equal(billed(w), 110000)
  })

  test('the voided invoice was deleted in Stripe: the rent can go out again', async () => {
    const w = world()
    await sendAll(w)
    w.S.invoices_.delete(w.at.invoice(LEASE).fields['Stripe Invoice ID'])
    w.at.invoice(LEASE).fields.Status = 'void'
    assert.equal((await sendAll(w))[0].ok, true)
    assert.equal(billed(w), 110000)
  })

  test('a payment plan sends both parts every month with no warnings', async () => {
    const w = world(d => d.schedule.push(half('recRow1', 'recPayer1', { 'Due Day': 19 }), half('recRow2', 'recPayer1', { 'Due Day': 1 })))
    for (const today of ['2026-12-15', '2026-12-22', '2027-01-12', '2027-01-22']) {
      for (const r of show(w, today)) assert.deepEqual([r.problems, r.warnings], [[], []], r.runKey)
      await sendAll(w, { today })
    }
    assert.equal(billed(w), 220000)
  })

  for (const days of [[1, 15], [24, 24], [28, 31], [30, 31], [29, 30, 31]]) {
    test(`a plan on days ${days.join(', ')}: two years of sends, $1,100 every month, no questions`, async () => {
      const w = world(d => {
        d.leases[0].fields['End Date'] = '2029-12-31'
        days.forEach((day, i) => d.schedule.push(scheduleRow(`recRow${i}`, { 'Due Day': day, 'Share Type': 'Percent', 'Share Value': 100 / days.length, Payer: [i ? 'recPayer2' : 'recPayer1'] })))
      })
      for (let i = 0; i < 740; i++) {
        const today = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)
        for (const r of show(w, today)) assert.deepEqual([r.problems, r.warnings], [[], []], r.runKey)
        await sendAll(w, { today })
      }
      const months = {}
      for (const { fields: f } of w.at.data.invoices) months[f['Due Date'].slice(0, 7)] = (months[f['Due Date'].slice(0, 7)] || 0) + Math.round(f['Amount Due'] * 100)
      const full = Object.entries(months).filter(([m]) => m < '2029')
      assert.equal(full.length, 24)
      assert.deepEqual(full.filter(([, c]) => c !== 110000), [])
    })
  }

  test("one payer's due day moves after their half went out: the other half still goes", async () => {
    const w = world(d => d.schedule.push(half('recRow1', 'recPayer1'), half('recRow2', 'recPayer2')))
    await send(w, ['recRow1:2026-12-24'])
    w.at.data.schedule[0].fields['Due Day'] = 8
    const row = show(w).find(r => r.scheduleId === 'recRow2')
    assert.deepEqual([row.problems, row.warnings], [[], []])
    await sendAll(w)
    assert.equal(billed(w), 110000)
  })

  for (const day of [1, 15, 24, 28, 29, 30, 31]) {
    test(`12 months in a row, due day ${day}: 12 invoices, no warnings, from the lease and from a row`, async () => {
      for (const viaRow of [false, true]) {
        const w = world(d => {
          d.leases[0].fields['Due Day Override'] = day
          d.leases[0].fields['End Date'] = '2028-12-31'
          if (viaRow) d.schedule.push(scheduleRow('recRow1', { 'Due Day': day }))
        })
        for (let i = 0; i < 365; i++) {
          const today = new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10)
          for (const r of show(w, today)) assert.deepEqual([r.problems, r.warnings], [[], []], r.runKey)
          await sendAll(w, { today })
        }
        // A year of daily sends, 10 days ahead, covers 12 or 13 due dates. Each once.
        const dates = w.at.data.invoices.map(r => r.fields['Due Date'])
        assert.equal(new Set(dates).size, dates.length)
        assert.equal(new Set(dates.map(x => x.slice(0, 7))).size, dates.length)
        assert.ok(dates.filter(x => x < '2028').length === 12, dates.join())
      }
    })
  }

  test('the month after a switch from lease to billing row goes out as normal', async () => {
    const w = world()
    await sendAll(w)
    add(w, scheduleRow('recRow1'))
    const [row] = show(w, '2027-01-15')
    assert.deepEqual([row.runKey, row.problems, row.warnings], ['recRow1:2027-01-24', [], []])
    await sendAll(w, { today: '2027-01-15' })
    assert.equal(billed(w), 220000)
  })

  test('a late fee or other charge due the same day is not rent', () => {
    for (const Kind of ['Late fee', 'Other']) {
      const w = world(d => d.invoices.push(rec('recX', { Kind, Status: 'open', 'Due Date': '2026-12-24', 'Amount Due': 1100, 'Lease Agreements': ['recLeaseA'], 'Stripe Invoice ID': 'in_x' })))
      assert.deepEqual(show(w).map(r => [r.runKey, r.warnings.length]), [[LEASE, 0]])
    }
  })

  test('a move-in invoice may hold the first rent: warns, does not hide it', () => {
    const w = world(d => d.invoices.push(rec('recX', { Kind: 'Move-in', Status: 'paid', 'Due Date': '2026-12-24', 'Amount Due': 2200, 'Lease Agreements': ['recLeaseA'] })))
    assert.match(show(w)[0].warnings[0].text, /move-in invoice due 2026-12-24/)
  })

  test('the lease is renewed under a new record after the rent went out: warns', async () => {
    const w = world()
    await sendAll(w)
    const old = w.at.data.leases[0]
    w.at.data.leases.push(rec('recLeaseB', { ...old.fields }))
    old.fields.Status = 'Closed'
    const [row] = show(w)
    assert.match(row.warnings[0].text, /same property on another lease/)
    await sendAll(w)
    assert.equal(billed(w), 110000)
    await send(w, [row.runKey], { accept: seen(row) })
    assert.equal(billed(w), 220000)
  })

  test("another lease's invoice on the same day changes nothing", () => {
    const w = world(d => d.invoices.push(rec('recX', { Kind: 'Rent', Status: 'open', 'Run Key': 'recLeaseB:2026-12-24', 'Due Date': '2026-12-24', 'Amount Due': 1100, 'Lease Agreements': ['recLeaseB'], Tenant: ['recPayer1'] })))
    assert.equal(show(w).length, 1)
  })
})
