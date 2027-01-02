// Late rent: Past Due, drafted late fees, Send and Skip. Runs the real code
// against the fake Airtable and Stripe in support/rentHarness.mjs.
// Rent is due Dec 24, 2026 with 5 grace days, so it is late from Dec 29.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildPreview } from '../supabase/functions/_shared/rentPreview.js'
import { sendRentInvoices } from '../supabase/functions/_shared/rentSend.js'
import { handleRentEvent } from '../supabase/functions/_shared/rentWebhook.js'
import { dueDateUnixNoonCentral } from '../supabase/functions/_shared/rentMath.js'
import { unitLateTerms } from '../supabase/functions/_shared/rentLease.js'
import {
  authorizeRentCall, isLateFeeRunKey, lateFeeRunKey, listLateFees, planLateRent, runDailyLateRent, sendLateFee, skipLateFee,
} from '../supabase/functions/_shared/rentLateFee.js'
import { rec, FakeAirtable, FakeStripe } from './support/rentHarness.mjs'

const A = 'recLeaseA:2026-12-24' // one payer, East Meadow, $1,100
const B = 'recLeaseB:2026-12-24' // Shepard Holdings, $1,650
const P1 = 'recPlan1:2026-12-24' // payment plan, $475, $45 override
const P2 = 'recPlan2:2027-01-08'
const FEE = lateFeeRunKey(A)
const LATE = '2026-12-29'

function world(mutate) {
  const unit = p => ({ Property: [p], 'Grace Period Days': 5, 'Late Fee Amount': 55, 'Late Fee Cap Percent': 0.1 })
  const lease = (u, t, rent) => ({
    Status: 'Open', 'Billing On': true, 'Start Date': '2026-06-24', 'End Date': '2027-06-23',
    'Rent Amount': rent, Property: [u], 'Tenant Management': [t],
  })
  const data = {
    schedule: [
      rec('recPlan1', { Active: true, Lease: ['recLeaseP'], Payer: ['recPayerP'], 'Share Type': 'Fixed', 'Share Value': 475, 'Due Day': 24, 'Late Fee Override': 45 }),
      rec('recPlan2', { Active: true, Lease: ['recLeaseP'], Payer: ['recPayerP'], 'Share Type': 'Fixed', 'Share Value': 475, 'Due Day': 8, 'Late Fee Override': 45 }),
    ],
    leases: [
      rec('recLeaseA', lease('recUnitA', 'recPayerA', 1100)),
      rec('recLeaseB', lease('recUnitB', 'recPayerB', 1650)),
      rec('recLeaseP', { ...lease('recUnitP', 'recPayerP', 950), 'Lease Invoice Line Item': ['recLineP'] }),
    ],
    lineItems: [rec('recLineP', { Name: 'Rent', 'Line Item Total': 950 })],
    tenants: [
      rec('recPayerA', { Name: 'Payer A', Email: 'a@example.com' }),
      rec('recPayerB', { Name: 'Payer B', Email: 'b@example.com' }),
      rec('recPayerP', { Name: 'Payer P', Email: 'p@example.com' }),
    ],
    units: [rec('recUnitA', unit('recPropA')), rec('recUnitB', unit('recPropB')), rec('recUnitP', unit('recPropP'))],
    properties: [
      rec('recPropA', { Address: '1 First St', 'Stripe Account': 'East Meadow Properties' }),
      rec('recPropB', { Address: '2 Second St', 'Stripe Account': 'Shepard Holdings' }),
      rec('recPropP', { Address: '3 Third St', 'Stripe Account': 'East Meadow Properties' }),
    ],
    invoices: [],
  }
  mutate?.(data)
  const w = { at: new FakeAirtable(data), stripe: { east_meadow: new FakeStripe('east_meadow'), shepard_holdings: new FakeStripe('shepard_holdings') } }
  w.deps = {
    stripeFor: a => { if (!w.stripe[a]) throw new Error('No rent Stripe account for this property'); return w.stripe[a] },
    createRecord: (t, f) => w.at.createRecord(t, f),
    updateRecord: (t, id, f) => w.at.updateRecord(t, id, f),
    invoicesByRunKey: k => w.at.invoicesByRunKey(k),
    invoicesBetween: (from, to) => w.at.invoicesBetween(from, to),
  }
  return w
}

async function sendRent(w, keys = [A], today = '2026-12-15') {
  const r = await sendRentInvoices({ runKeys: keys, data: w.at.snapshot(), today, deps: w.deps, nowMs: () => Date.parse(`${today}T15:00:00Z`) })
  for (const x of r.results) assert.equal(x.ok, true, x.error)
}
const daily = (w, today = LATE, data = w.at.snapshot()) => runDailyLateRent({ data, today, deps: w.deps })
const fees = (w, today = LATE) => listLateFees(w.at.snapshot(), today)
const sendFee = (w, { key = FEE, cents = 5500, today = LATE, data = w.at.snapshot() } = {}) =>
  sendLateFee({ runKey: key, expectedCents: cents, data, today, deps: w.deps })
const skipFee = (w, key = FEE, today = LATE) => skipLateFee({ runKey: key, today, deps: w.deps })
const row = (w, key) => w.at.invoice(key)?.fields
const stripeFees = (w, acct = 'east_meadow') => w.stripe[acct].allInvoices().filter(i => i.metadata.run_key?.startsWith('late-fee:'))
const event = (w, ev, acct = 'east_meadow') => handleRentEvent(ev, acct, w.at.webhookDeps(w.stripe, acct))
const editUnit = fields => d => Object.assign(d.units[0].fields, fields)

async function lateWorld(mutate, keys) {
  const w = world(mutate)
  await sendRent(w, keys)
  await daily(w)
  return w
}

describe('daily check: Past Due', () => {
  test('nothing through the last grace day (Dec 28), Past Due from Dec 29', async () => {
    const w = world()
    await sendRent(w)
    await daily(w, '2026-12-28')
    assert.equal(row(w, A).Status, 'open')
    assert.equal(row(w, FEE), undefined)
    const r = await daily(w, '2026-12-29')
    assert.deepEqual([r.markedPastDue, r.feesDrafted, r.errors], [1, 1, []])
    assert.equal(row(w, A).Status, 'Past Due')
  })

  test('a last grace day on a Sunday gives the tenant through Monday', async () => {
    // Due Dec 23: day 5 is Sunday Dec 27, so Monday Dec 28 is still on time.
    const w = world(d => { d.leases[0].fields['Start Date'] = '2026-06-23' })
    await sendRent(w, ['recLeaseA:2026-12-23'])
    await daily(w, '2026-12-28')
    assert.equal(row(w, 'recLeaseA:2026-12-23').Status, 'open')
    await daily(w, '2026-12-29')
    assert.equal(row(w, 'recLeaseA:2026-12-23').Status, 'Past Due')
  })

  test('a failed payment goes Past Due too', async () => {
    const w = world()
    await sendRent(w)
    row(w, A).Status = 'failed'
    await daily(w)
    assert.equal(row(w, A).Status, 'Past Due')
  })

  for (const s of ['processing', 'paid', 'void', 'draft', 'refunded', 'disputed', 'uncollectible']) {
    test(`${s} never becomes Past Due and gets no fee`, async () => {
      const w = world()
      await sendRent(w)
      Object.assign(row(w, A), { Status: s }, s === 'draft' ? { 'Stripe Invoice ID': '' } : {})
      await daily(w, '2027-01-20')
      assert.equal(row(w, A).Status, s)
      assert.equal(w.at.data.invoices.length, 1)
    })
  }

  test('a payment that lands after the job read its list, but before it writes, wins', async () => {
    for (const change of [{ Status: 'processing' }, { Status: 'paid', 'Amount Paid': 1100 }]) {
      const w = world()
      await sendRent(w)
      const stale = w.at.snapshot()
      Object.assign(row(w, A), change)
      const r = await daily(w, LATE, stale)
      assert.equal(row(w, A).Status, change.Status)
      assert.deepEqual([r.markedPastDue, r.feesDrafted], [0, 0])
    }
  })

  test('a paid row that was overwritten with Past Due is put back by the next check', async () => {
    const w = await lateWorld()
    row(w, A)['Amount Paid'] = 1100 // paid landed in the instant before Past Due was written
    await daily(w, '2026-12-30')
    assert.equal(row(w, A).Status, 'paid')
  })

  test('two rows for one rent invoice (two tabs): paid on one means neither is late', async () => {
    const w = world()
    await sendRent(w)
    w.at.data.invoices.push(rec('recTwin', { ...row(w, A) }))
    row(w, A).Status = 'paid'
    await daily(w)
    assert.equal(w.at.data.invoices.find(r => r.id === 'recTwin').fields.Status, 'open')
    assert.equal(row(w, FEE), undefined)
  })

  test('hand-made rows, other kinds and late fees themselves are left alone', async () => {
    const w = world(d => {
      d.invoices.push(
        rec('recOld', { Status: 'open', 'Due Date': '2025-02-26', 'Stripe Invoice ID': 'ABC' }),
        rec('recMove', { Status: 'open', Kind: 'Move-in', 'Run Key': 'recX:2026-11-01', 'Due Date': '2026-11-01', 'Amount Due': 900 }),
        rec('recFee', { Status: 'open', Kind: 'Late fee', 'Run Key': 'late-fee:recX:2026-10-01', 'Due Date': '2026-10-10', 'Amount Due': 55 }),
      )
    })
    await daily(w, '2027-01-20')
    assert.equal(w.at.writes.length, 0)
  })

  test('it never calls Stripe, and one bad row does not stop the rest', async () => {
    const w = world()
    await sendRent(w, [A, B])
    const calls = w.stripe.east_meadow.calls.length + w.stripe.shepard_holdings.calls.length
    const real = w.deps.updateRecord
    let failed = false
    w.deps.updateRecord = async (...a) => { if (!failed) { failed = true; throw new Error('Airtable down') } return real(...a) }
    const r = await daily(w)
    assert.equal(r.errors.length, 1)
    assert.equal(r.feesDrafted, 1)
    assert.equal(w.stripe.east_meadow.calls.length + w.stripe.shepard_holdings.calls.length, calls)
    // The next run picks up what failed.
    await daily(w, '2026-12-30')
    assert.equal(fees(w).length, 2)
  })

  test('emailing the invoice again does not turn Past Due back to open', async () => {
    const w = await lateWorld()
    assert.equal(await event(w, w.stripe.east_meadow.sentEvent(row(w, A)['Stripe Invoice ID'])), 'kept:Past Due')
    assert.equal(row(w, A).Status, 'Past Due')
  })
})

describe('daily check: the fee draft', () => {
  test('one draft, Kind Late fee, $55 on $1,100, same payer and account, nothing in Stripe', async () => {
    const w = await lateWorld()
    const f = row(w, FEE)
    assert.equal(f.Kind, 'Late fee')
    assert.equal(f.Status, 'draft')
    assert.equal(f['Amount Due'], 55)
    assert.deepEqual(f.Tenant, ['recPayerA'])
    assert.deepEqual(f['Lease Agreements'], ['recLeaseA'])
    assert.equal(f['Stripe Account'], 'East Meadow Properties')
    assert.equal(f['Stripe Invoice ID'], undefined)
    assert.equal(stripeFees(w).length, 0)
  })

  test('Late Fee Cap Percent arrives from Airtable as 0.1 and means 10%', () => {
    assert.equal(unitLateTerms(rec('u', { 'Late Fee Cap Percent': 0.1 })).capPct, 10)
    assert.equal(unitLateTerms(rec('u', { 'Late Fee Cap Percent': 0.07 })).capPct, 7)
  })

  test('running again, the next day, or twice at once from the same list makes no second fee', async () => {
    const w = world()
    await sendRent(w)
    const stale = w.at.snapshot()
    await daily(w, LATE, stale)
    await daily(w, LATE, stale)
    await daily(w)
    await daily(w, '2027-01-15')
    assert.equal(w.at.data.invoices.filter(r => r.fields.Kind === 'Late fee').length, 1)
  })

  test('partial payment: the cap uses what is still unpaid ($800 of $1,100 paid, 10% of $300 is $30)', async () => {
    const w = world()
    await sendRent(w)
    row(w, A)['Amount Paid'] = 800
    await daily(w)
    assert.equal(row(w, FEE)['Amount Due'], 30)
  })

  test('payment plan: the $45 override, one fee and one grace period per installment', async () => {
    const w = world()
    await sendRent(w, [P1])
    await sendRent(w, [P2], '2026-12-30')
    await daily(w, '2027-01-12') // second one is due Jan 8, on time through Jan 12
    assert.equal(row(w, lateFeeRunKey(P1))['Amount Due'], 45)
    assert.equal(row(w, P2).Status, 'open')
    await daily(w, '2027-01-13')
    assert.equal(row(w, lateFeeRunKey(P2))['Amount Due'], 45)
    assert.equal(w.at.data.invoices.filter(r => r.fields.Kind === 'Late fee').length, 2)
  })

  for (const [name, fields, pastDue] of [
    ['grace', { 'Grace Period Days': undefined }, false],
    ['a grace of 0', { 'Grace Period Days': 0 }, false],
    ['the fee', { 'Late Fee Amount': undefined }, true],
    ['the cap', { 'Late Fee Cap Percent': undefined }, true],
    ['a cap over 100%', { 'Late Fee Cap Percent': 10 }, true],
  ]) {
    test(`missing or wrong unit terms (${name}): no fee and a plain message`, async () => {
      const w = world(editUnit(fields))
      // The rent preview won't send without grace and a fee, so put the sent row in directly.
      w.at.data.invoices.push(rec('recSent', {
        Kind: 'Rent', Status: 'open', 'Run Key': A, 'Due Date': '2026-12-24', 'Amount Due': 1100, 'Stripe Invoice ID': 'in_x',
        'Stripe Account': 'East Meadow Properties', 'Lease Agreements': ['recLeaseA'], Tenant: ['recPayerA'], Property: ['recPropA'],
      }))
      const r = await daily(w)
      assert.equal(r.feesDrafted, 0)
      assert.equal(row(w, A).Status, pastDue ? 'Past Due' : 'open')
      assert.equal(r.notes.length, 1)
      assert.match(r.notes[0].text, /is not set on the rental unit/)
    })
  }

  test('Billing On off, or a closed lease: no fee', async () => {
    for (const change of [{ 'Billing On': false }, { Status: 'Closed' }]) {
      const w = world()
      await sendRent(w)
      Object.assign(w.at.data.leases[0].fields, change)
      const r = await daily(w)
      assert.equal(r.feesDrafted, 0)
      assert.equal(r.notes.length, 1)
    }
  })
})

describe('Send', () => {
  test('makes one emailed Stripe invoice for the same customer that was billed the rent', async () => {
    const w = await lateWorld()
    const [f] = fees(w)
    assert.deepEqual([f.amount, f.payerName, f.accountName, f.blocked], [55, 'Payer A', 'East Meadow Properties', null])
    const r = await sendFee(w)
    assert.equal(r.ok, true, r.error)
    const [inv] = stripeFees(w)
    const rent = w.stripe.east_meadow.allInvoices().find(i => i.metadata.run_key === A)
    assert.equal(inv.customer, rent.customer)
    assert.equal(inv.total, 5500)
    assert.equal(inv.status, 'open')
    assert.equal(inv.emails, 1)
    assert.equal(inv.auto_advance, false)
    assert.equal(inv.due_date, dueDateUnixNoonCentral('2027-01-05'))
    assert.deepEqual(inv.payment_settings.payment_method_types, ['us_bank_account'])
    assert.equal(row(w, FEE).Status, 'open')
    assert.equal(row(w, FEE)['Stripe Invoice ID'], inv.id)
    assert.equal(fees(w).length, 0)
  })

  test('the fee goes through the account that billed the rent', async () => {
    const w = await lateWorld(null, [B])
    assert.equal((await sendFee(w, { key: lateFeeRunKey(B) })).ok, true)
    assert.equal(stripeFees(w, 'shepard_holdings').length, 1)
    assert.equal(w.stripe.east_meadow.allInvoices().length, 0)
  })

  test('the webhook marks the fee paid and leaves the rent alone', async () => {
    const w = await lateWorld()
    await sendFee(w)
    await event(w, w.stripe.east_meadow.paid(row(w, FEE)['Stripe Invoice ID'], Date.UTC(2026, 11, 30, 18) / 1000))
    assert.equal(row(w, FEE).Status, 'paid')
    assert.equal(row(w, FEE)['Amount Paid'], 55)
    assert.equal(row(w, A).Status, 'Past Due')
  })

  test('tapping twice, two tabs, or a stale page: one Stripe invoice, one email', async () => {
    const w = await lateWorld()
    const stale = w.at.snapshot()
    w.stripe.east_meadow.searchIndexLags = true
    await sendFee(w, { data: stale })
    assert.equal((await sendFee(w, { data: stale })).ok, false)
    assert.equal((await sendFee(w)).ok, false)
    assert.equal(stripeFees(w).length, 1)
    assert.equal(stripeFees(w)[0].emails, 1)
  })

  test('two taps at the very same moment still leave one Stripe invoice for $55', async () => {
    const w = await lateWorld()
    w.stripe.east_meadow.searchIndexLags = true
    await Promise.all([sendFee(w), sendFee(w)])
    assert.equal(stripeFees(w).length, 1)
    assert.equal(stripeFees(w)[0].total, 5500)
  })

  test('after sending, the daily check never drafts another', async () => {
    const w = await lateWorld()
    await sendFee(w)
    for (const s of ['open', 'paid', 'void', 'failed']) {
      row(w, FEE).Status = s
      await daily(w, '2027-01-20')
      assert.equal(w.at.data.invoices.length, 2)
    }
  })

  test('rent paid before the tap: the draft says so and Send is off', async () => {
    const w = await lateWorld()
    await event(w, w.stripe.east_meadow.paid(row(w, A)['Stripe Invoice ID'], Date.UTC(2026, 11, 30, 18) / 1000))
    assert.match(fees(w)[0].blocked, /The rent was paid on 2026-12-30/)
    assert.match((await sendFee(w)).error, /rent was paid/)
    assert.equal(stripeFees(w).length, 0)
  })

  test('rent paid in Stripe but not yet in Airtable: the live check stops it', async () => {
    const w = await lateWorld()
    w.stripe.east_meadow.paid(row(w, A)['Stripe Invoice ID'], 1) // event never delivered
    assert.match((await sendFee(w)).error, /Stripe shows this rent invoice as paid/)
    assert.equal(stripeFees(w).length, 0)
    assert.match(fees(w)[0].blocked, /The rent was paid/)
    assert.deepEqual([row(w, A).Status, row(w, A)['Amount Paid']], ['paid', 1100])
  })

  test('a bank payment on its way stops it, from Airtable or live from Stripe', async () => {
    const w = await lateWorld()
    w.stripe.east_meadow.startBankPayment(row(w, A)['Stripe Invoice ID'])
    assert.match((await sendFee(w)).error, /payment for this rent on its way/)
    row(w, A).Status = 'processing'
    assert.match(fees(w)[0].blocked, /is clearing/)
    assert.equal(stripeFees(w).length, 0)
  })

  test('part paid between draft and Send: asks again with the lower fee, then sends that', async () => {
    const w = await lateWorld()
    w.stripe.east_meadow.payPart(row(w, A)['Stripe Invoice ID'], 80000)
    assert.match((await sendFee(w)).error, /now \$30\.00/)
    assert.equal(stripeFees(w).length, 0)
    assert.equal(fees(w)[0].cents, 3000)
    assert.equal((await sendFee(w, { cents: 3000 })).ok, true)
    assert.equal(stripeFees(w)[0].total, 3000)
    assert.equal(row(w, FEE)['Amount Due'], 30)
  })

  test('needs the exact amount he saw', async () => {
    const w = await lateWorld()
    for (const cents of [null, NaN, 5400, '5500']) assert.equal((await sendFee(w, { cents })).ok, false)
    assert.equal(stripeFees(w).length, 0)
  })

  test('if Stripe cannot be checked, or the linked invoice is something else, nothing is sent', async () => {
    const w = await lateWorld()
    const real = w.stripe.east_meadow.paymentIntents.retrieve
    w.stripe.east_meadow.paymentIntents.retrieve = async () => { throw new Error('no permission') }
    assert.match((await sendFee(w)).error, /Could not check the rent invoice/)
    w.stripe.east_meadow.paymentIntents.retrieve = real
    row(w, A)['Stripe Invoice ID'] = w.stripe.east_meadow.addHandMadeInvoice().id
    assert.match((await sendFee(w)).error, /for something else/)
    assert.equal(stripeFees(w).length, 0)
  })

  test('a send that dies partway is finished by tapping Send again', async () => {
    for (const step of ['invoiceItems.create', 'invoices.finalizeInvoice', 'invoices.sendInvoice']) {
      const w = await lateWorld()
      const [obj, fn] = step.split('.')
      const S = w.stripe.east_meadow
      const real = S[obj][fn]
      S[obj][fn] = async () => { throw new Error('network dropped') }
      assert.match((await sendFee(w)).error, /network dropped/)
      assert.equal(row(w, FEE).Status, 'draft')
      assert.match(fees(w)[0].lastError, /network dropped/)
      S[obj][fn] = real
      assert.equal((await sendFee(w, { today: '2026-12-31' })).ok, true, step)
      assert.equal(stripeFees(w).length, 1)
      assert.equal(stripeFees(w)[0].total, 5500)
      assert.equal(row(w, FEE)['Failure Reason'], '')
    }
  })

  // After a first try that stopped at `step`, the fee drops to $45 before he taps again.
  async function changedAfterStop(step) {
    const w = await lateWorld()
    const S = w.stripe.east_meadow
    const real = S.invoices[step]
    S.invoices[step] = async () => { throw new Error('network dropped') }
    await sendFee(w)
    S.invoices[step] = real
    w.at.data.units[0].fields['Late Fee Amount'] = 45
    return w
  }

  test('fee changed after a try that left a Stripe draft: the old draft goes, the next tap sends $45', async () => {
    const w = await changedAfterStop('finalizeInvoice')
    assert.match((await sendFee(w, { cents: 4500 })).error, /old Stripe draft was removed/)
    assert.equal(stripeFees(w).length, 0)
    assert.equal((await sendFee(w, { cents: 4500 })).ok, true)
    assert.deepEqual(stripeFees(w).map(i => [i.total, i.emails]), [[4500, 1]])
  })

  test('fee changed after Stripe already finalized $55: never emailed under a $45 button', async () => {
    const w = await changedAfterStop('sendInvoice')
    const r = await sendFee(w, { cents: 4500 })
    assert.equal(r.ok, false)
    assert.match(r.error, /already made this fee in Stripe for \$55\.00/)
    assert.equal(stripeFees(w)[0].emails, undefined)
  })

  test('a credit on the rent lowers the fee once, without a refresh loop', async () => {
    const w = await lateWorld()
    w.stripe.east_meadow.invoices_.get(row(w, A)['Stripe Invoice ID']).credited = 70000
    assert.match((await sendFee(w)).error, /now \$40\.00/)
    assert.equal(fees(w)[0].cents, 4000)
    assert.equal((await sendFee(w, { cents: 4000 })).ok, true)
  })

  test('a retry after the first due date passed gets a new one, the same in Stripe and Airtable', async () => {
    const w = await lateWorld()
    const S = w.stripe.east_meadow
    const real = S.invoices.finalizeInvoice
    S.invoices.finalizeInvoice = async () => { throw new Error('network dropped') }
    await sendFee(w)
    S.invoices.finalizeInvoice = real
    S.nowSec = dueDateUnixNoonCentral('2027-01-10')
    assert.equal((await sendFee(w, { today: '2027-01-10' })).ok, true)
    assert.equal(stripeFees(w)[0].due_date, dueDateUnixNoonCentral('2027-01-17'))
    assert.equal(row(w, FEE)['Due Date'], '2027-01-17')
  })

  test('skipped in another tab while Send is running: the tenant is not emailed', async () => {
    const w = await lateWorld()
    const S = w.stripe.east_meadow
    const real = S.invoiceItems.create
    S.invoiceItems.create = async (...a) => { row(w, FEE).Status = 'void'; return real(...a) }
    assert.equal((await sendFee(w)).ok, false)
    assert.equal(row(w, FEE).Status, 'void')
    assert.equal(stripeFees(w).length, 0)
  })

  test('sent, but the portal could not save it: says so instead of "not sent"', async () => {
    const w = await lateWorld()
    const real = w.deps.updateRecord
    w.deps.updateRecord = async (...a) => { if (stripeFees(w)[0]?.emails) throw new Error('Airtable down'); return real(...a) }
    const r = await sendFee(w)
    assert.equal(r.ok, true)
    assert.match(r.warning, /was sent, but/)
  })

  test('voided in Stripe: the fee stays off for good', async () => {
    const w = await lateWorld()
    const S = w.stripe.east_meadow
    const real = S.invoices.sendInvoice
    S.invoices.sendInvoice = async () => { throw new Error('network dropped') }
    await sendFee(w)
    S.invoices.sendInvoice = real
    S.voided(row(w, FEE)['Stripe Invoice ID']) // event never delivered
    assert.match((await sendFee(w)).error, /voided in Stripe/)
    await daily(w, '2027-01-20')
    assert.equal(fees(w).length, 0)
    assert.equal(w.at.data.invoices.length, 2)
  })
})

describe('Skip', () => {
  test('stays skipped: hidden, cannot be sent, never drafted again', async () => {
    const w = await lateWorld()
    assert.equal((await skipFee(w)).ok, true)
    assert.equal(row(w, FEE).Status, 'void')
    assert.match(row(w, FEE).Notes, /skipped in the portal on 2026-12-29/)
    assert.equal(fees(w).length, 0)
    assert.equal((await sendFee(w)).ok, false)
    await daily(w, '2027-01-20')
    assert.equal(w.at.data.invoices.length, 2)
    assert.equal(stripeFees(w).length, 0)
  })

  test('skipped in one tab, then sent from a stale one: not sent', async () => {
    const w = await lateWorld()
    const stale = w.at.snapshot()
    await skipFee(w)
    assert.equal((await sendFee(w, { data: stale })).ok, false)
    assert.equal(stripeFees(w).length, 0)
  })

  test('a sent fee cannot be skipped, and a rent row never can', async () => {
    const w = await lateWorld()
    await sendFee(w)
    assert.equal((await skipFee(w)).ok, false)
    assert.equal((await skipFee(w, A)).ok, false)
    assert.equal(row(w, A).Status, 'Past Due')
  })

  test('after a half-finished send: removes the unsent Stripe draft, but not an invoice the tenant can pay', async () => {
    const w = await lateWorld()
    const S = w.stripe.east_meadow
    const real = S.invoices.finalizeInvoice
    S.invoices.finalizeInvoice = async () => { throw new Error('network dropped') }
    await sendFee(w)
    assert.equal((await skipFee(w)).ok, true)
    assert.equal(stripeFees(w).length, 0)

    const w2 = await lateWorld()
    w2.stripe.east_meadow.invoices.sendInvoice = async () => { throw new Error('network dropped') }
    await sendFee(w2)
    assert.match((await skipFee(w2)).error, /already open in Stripe/)
    assert.equal(row(w2, FEE).Status, 'draft')
    S.invoices.finalizeInvoice = real
  })
})

describe('around the edges', () => {
  test('a late fee due on the next rent date does not hide that rent', async () => {
    const w = world(d => {
      d.invoices.push(rec('recFee', { Kind: 'Late fee', Status: 'open', 'Run Key': 'late-fee:recLeaseA:2026-11-24', 'Due Date': '2026-12-24', 'Lease Agreements': ['recLeaseA'], 'Stripe Invoice ID': 'in_f' }))
    })
    assert.ok(buildPreview(w.at.snapshot(), '2026-12-15').rows.find(r => r.runKey === A))
  })

  test('planning changes nothing', async () => {
    const w = world()
    await sendRent(w)
    const n = w.at.writes.length
    assert.deepEqual(planLateRent(w.at.snapshot(), LATE).items.map(i => i.rentKey), [A])
    assert.equal(w.at.writes.length, n)
  })

  test('only real late fee keys are accepted', () => {
    assert.equal(isLateFeeRunKey(FEE), true)
    for (const bad of [A, '', null, "late-fee:x'),1=1", 'late-fee:recA:2026-12-24 ']) assert.equal(isLateFeeRunKey(bad), false)
  })
})

describe('who may call what', () => {
  const admin = async () => {}
  const notAdmin = async () => { throw Object.assign(new Error('Not authorized'), { status: 403 }) }
  const noSession = async () => { throw new Error('Missing authorization header') }

  test("the scheduler's key runs daily and nothing else, even with an admin session", async () => {
    assert.equal(await authorizeRentCall({ action: 'daily', cronKeyValid: true, requireAdmin: noSession }), null)
    for (const action of ['preview', 'send', 'late-fee-send', 'late-fee-skip', undefined]) {
      assert.equal((await authorizeRentCall({ action, cronKeyValid: true, requireAdmin: admin })).status, 403)
    }
  })

  test('without it, every action needs an admin', async () => {
    for (const action of ['daily', 'preview', 'send', 'late-fee-send', 'late-fee-skip']) {
      assert.equal(await authorizeRentCall({ action, cronKeyValid: false, requireAdmin: admin }), null)
      assert.equal((await authorizeRentCall({ action, cronKeyValid: false, requireAdmin: notAdmin })).status, 403)
      assert.equal((await authorizeRentCall({ action, cronKeyValid: false, requireAdmin: noSession })).status, 401)
    }
  })

  test('the function checks the caller before it reads or writes anything', () => {
    const src = readFileSync(new URL('../supabase/functions/rent-invoices/index.ts', import.meta.url), 'utf8')
    const gate = src.indexOf('await authorizeRentCall(')
    assert.ok(gate > 0 && gate < src.indexOf('await loadData()'))
    assert.doesNotMatch(src, /guardCaller\(/)
  })
})
