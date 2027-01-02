// Rent invoicing scenarios (docs/rent-invoicing-test-plan.md).
// Runs the real preview, send and webhook code against an in-memory Airtable
// and a fake Stripe per account. No keys, no network.
//
// Cases the code doesn't support yet are written as `todo` tests: they state
// the expected behavior from the spec and show up as TODO, not as failures.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildPreview } from '../supabase/functions/_shared/rentPreview.js'
import { sendRentInvoices } from '../supabase/functions/_shared/rentSend.js'
import { handleWebhookRequest } from '../supabase/functions/_shared/rentWebhook.js'
import { lateFeeCents, lateFeeDate } from '../supabase/functions/_shared/rentLease.js'
import { dueDateUnixNoonCentral } from '../supabase/functions/_shared/rentMath.js'
import { rec, FakeAirtable, FakeStripe, signStripe, verifyStripe, TEST_SECRETS } from './support/rentHarness.mjs'

const PHASE2 = 'phase 2: not built yet'

// ---------- Fixture: test payer on 182 Virginia, 195 Kingwood (lease-driven), 589 Dyer payment plan ----------
function fixture() {
  return {
    schedule: [
      rec('recSchedTest00001', {
        Name: 'TEST 182 Virginia, Thomas, 24th', Active: true, Lease: ['recLease182000001'], Payer: ['recTestPayer00001'],
        'Share Type': 'Full', 'Due Day': 24,
      }),
      rec('recSchedDyer19001', {
        Name: '589 Dyer, 19th', Active: true, Lease: ['recLeaseDyer00001'], Payer: ['recDyerPayer00001'],
        'Share Type': 'Fixed', 'Share Value': 475, 'Due Day': 19, 'Late Fee Override': 45,
      }),
      rec('recSchedDyer01001', {
        Name: '589 Dyer, 1st', Active: true, Lease: ['recLeaseDyer00001'], Payer: ['recDyerPayer00001'],
        'Share Type': 'Fixed', 'Share Value': 475, 'Due Day': 1, 'Late Fee Override': 45,
      }),
    ],
    leases: [
      rec('recLease182000001', {
        Name: 'Tristan Smith and Katelyn Holder', Status: 'Open', 'Billing On': true,
        'Start Date': '2026-11-24', 'End Date': '2027-11-23', 'Rent Amount': 1100,
        Property: ['recUnit182000001'], 'Tenant Management': ['recTristan000001'],
        'Lease Invoice Line Item': ['recLine182000001'],
      }),
      rec('recLeaseKing00001', {
        Name: 'Dillan and Shelby', Status: 'Open', 'Billing On': true,
        'Start Date': '2026-06-19', 'End Date': '2027-06-18', 'Rent Amount': 1650, 'Pet Rent': 35,
        Property: ['recUnitKing00001'], 'Tenant Management': ['recDillan0000001'],
      }),
      rec('recLeaseDyer00001', {
        Name: '589 Dyer plan', Status: 'Open', 'Billing On': true,
        'Start Date': '2026-06-01', 'End Date': '2027-05-31', 'Rent Amount': 950,
        Property: ['recUnitDyer00001'], 'Tenant Management': ['recDyerPayer00001'],
        'Lease Invoice Line Item': ['recLineDyer000001'],
      }),
    ],
    lineItems: [
      rec('recLine182000001', { Name: 'Rent 182 Virginia St Cookeville', 'Line Item Total': 1100 }),
      rec('recLineDyer000001', { Name: 'Rent 589 Dyer Cemetery Rd', 'Line Item Total': 950 }),
    ],
    tenants: [
      rec('recTestPayer00001', { Name: 'TEST PAYER - Thomas (Stripe test mode)', Email: 'test-payer@example.com' }),
      rec('recTristan000001', { Name: 'Tristan Smith', Email: 'tristan@example.com' }),
      // Kingwood tenant holds a customer ID from the East Meadow account: not valid in Shepard Holdings.
      rec('recDillan0000001', { Name: 'Dillan Bouldin', Email: 'dillan@example.com', 'Stripe Customer ID': 'cus_from_east_meadow' }),
      rec('recDyerPayer00001', { Name: 'Dyer Payer', Email: 'dyer@example.com' }),
    ],
    units: [
      rec('recUnit182000001', { Property: ['recProp182000001'], 'Grace Period Days': 5, 'Late Fee Amount': 55, 'Late Fee Cap Percent': 0.1 }),
      rec('recUnitKing00001', { Property: ['recPropKing00001'], 'Grace Period Days': 5, 'Late Fee Amount': 55, 'Late Fee Cap Percent': 0.1 }),
      rec('recUnitDyer00001', { Property: ['recPropDyer00001'], 'Grace Period Days': 5, 'Late Fee Amount': 55, 'Late Fee Cap Percent': 0.1 }),
    ],
    properties: [
      rec('recProp182000001', { Address: '182 Virginia St Cookeville TN', 'Stripe Account': 'East Meadow Properties' }),
      rec('recPropKing00001', { Address: '195 Kingwood Dr', 'Stripe Account': 'Shepard Holdings' }),
      rec('recPropDyer00001', { Address: '589 Dyer Cemetery Rd', 'Stripe Account': 'East Meadow Properties' }),
    ],
    invoices: [],
  }
}

const TEST_KEY = 'recSchedTest00001:2026-12-24'
const KING_KEY = 'recLeaseKing00001:2026-12-19'
const DYER19_KEY = 'recSchedDyer19001:2026-12-19'
const DYER01_KEY = 'recSchedDyer01001:2027-01-01'
const PAID_AT = Date.UTC(2026, 11, 20, 18) / 1000 // Dec 20, noon Central

function world(mutate) {
  const data = fixture()
  if (mutate) mutate(data)
  return {
    at: new FakeAirtable(data),
    stripe: { east_meadow: new FakeStripe('east_meadow'), shepard_holdings: new FakeStripe('shepard_holdings') },
    keysSet: new Set(['east_meadow', 'shepard_holdings']),
  }
}

function preview(w, today) {
  return buildPreview(w.at.snapshot(), today)
}

// Same wiring as rent-invoices/index.ts, but every Airtable/Stripe call lands in the fakes.
function send(w, runKeys, today, { data } = {}) {
  return sendRentInvoices({
    runKeys,
    data: data ?? w.at.snapshot(),
    today,
    deps: {
      stripeFor: account => {
        if (!w.stripe[account]) throw new Error('No rent Stripe account for this property')
        if (!w.keysSet.has(account)) throw new Error(`Stripe key not set for this account (STRIPE_${account.toUpperCase()}_KEY)`)
        return w.stripe[account]
      },
      createRecord: (t, f) => w.at.createRecord(t, f),
      updateRecord: (t, id, f) => w.at.updateRecord(t, id, f),
      invoicesBetween: (from, to) => w.at.invoicesBetween(from, to),
    },
    nowMs: () => Date.parse(`${today}T15:00:00Z`),
  })
}

// Deliver an event the way Stripe does: JSON body + Stripe-Signature header, to ?account=<account>.
function deliver(w, account, event, { secret, header, body, method = 'POST', signedAt } = {}) {
  const raw = body ?? JSON.stringify(event)
  const secretName = account === 'shepard_holdings' ? 'STRIPE_SHEPARD_HOLDINGS_WEBHOOK_SECRET' : 'STRIPE_EAST_MEADOW_WEBHOOK_SECRET'
  const signature = header === undefined ? signStripe(JSON.stringify(event), secret ?? TEST_SECRETS[secretName], signedAt) : header
  return handleWebhookRequest({
    method,
    account,
    rawBody: raw,
    signature,
    getSecret: name => TEST_SECRETS[name] ?? '',
    verify: (r, s, sec) => verifyStripe(r, s, sec),
    deps: w.at.webhookDeps(w.stripe, account),
    now: new Date('2026-12-20T18:00:05Z'),
  })
}

const status = (w, key) => w.at.invoice(key)?.fields.Status
const stripeIdOf = (w, key) => w.at.invoice(key)?.fields['Stripe Invoice ID']

async function sendAndPayTest(w) {
  const r = await send(w, [TEST_KEY], '2026-12-15')
  assert.equal(r.results[0].ok, true, r.results[0].error)
  return stripeIdOf(w, TEST_KEY)
}

// =====================================================================
describe('T1 normal send and pay (Stripe test bank account)', () => {
  test('preview lists the test row: $1,100, due Dec 24, East Meadow, no problems', () => {
    const w = world()
    const row = preview(w, '2026-12-15').rows.find(r => r.runKey === TEST_KEY)
    assert.ok(row)
    assert.equal(row.cents, 110000)
    assert.equal(row.account, 'east_meadow')
    assert.equal(row.payerName, 'TEST PAYER - Thomas (Stripe test mode)')
    assert.deepEqual(row.problems, [])
  })

  test('preview changes nothing anywhere', () => {
    const w = world()
    preview(w, '2026-12-15')
    assert.equal(w.at.writes.length, 0)
    assert.equal(w.stripe.east_meadow.calls.length, 0)
  })

  test('send makes one Lease Invoice row and one open, emailed Stripe invoice set up for ACH', async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    const li = w.at.invoice(TEST_KEY).fields
    assert.equal(li.Status, 'open')
    assert.equal(li.Kind, 'Rent')
    assert.equal(li['Amount Due'], 1100)
    assert.equal(li['Due Date'], '2026-12-24')
    assert.equal(li['Issued Date'], '2026-12-15')
    assert.equal(li['Stripe Account'], 'East Meadow Properties')
    assert.deepEqual(li.Tenant, ['recTestPayer00001'])
    assert.ok(li['Stripe Hosted URL'].includes(sid))

    // Airtable row was created before any Stripe write.
    assert.equal(w.at.writes[0].op, 'create')

    const inv = w.stripe.east_meadow.allInvoices()
    assert.equal(inv.length, 1)
    assert.equal(inv[0].status, 'open')
    assert.equal(inv[0].sent, true)
    assert.equal(inv[0].total, 110000)
    assert.equal(inv[0].collection_method, 'send_invoice')
    assert.deepEqual(inv[0].payment_settings.payment_method_types, ['us_bank_account'])
    assert.equal(inv[0].due_date, dueDateUnixNoonCentral('2026-12-24'))
    assert.equal(inv[0].metadata.source, 'shep_portal_rent')
    assert.equal(inv[0].metadata.run_key, TEST_KEY)
    assert.equal(w.stripe.shepard_holdings.allInvoices().length, 0)

    // The test payer gets a Stripe customer, saved back on the Tenants record.
    const payer = w.at.data.tenants.find(t => t.id === 'recTestPayer00001')
    assert.equal(payer.fields['Stripe Customer ID'], inv[0].customer)
  })

  test('webhooks move the row open -> processing -> paid, with amount and date paid', async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    const S = w.stripe.east_meadow

    assert.equal((await deliver(w, 'east_meadow', S.sentEvent(sid))).status, 200)
    assert.equal(status(w, TEST_KEY), 'open')

    const p = await deliver(w, 'east_meadow', S.processing(sid))
    assert.equal(p.body.outcome, 'updated:processing')
    assert.equal(status(w, TEST_KEY), 'processing')

    const paid = await deliver(w, 'east_meadow', S.paid(sid, PAID_AT))
    assert.equal(paid.body.outcome, 'updated:paid')
    const li = w.at.invoice(TEST_KEY).fields
    assert.equal(li.Status, 'paid')
    assert.equal(li['Amount Paid'], 1100)
    assert.equal(li['Paid Date'], '2026-12-20')
    assert.equal(li['Last Webhook Event'], 'invoice.paid')
  })

  test('a late, out-of-order invoice.sent or processing event never moves a paid row backwards', async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    const S = w.stripe.east_meadow
    await deliver(w, 'east_meadow', S.paid(sid, PAID_AT))
    assert.equal((await deliver(w, 'east_meadow', S.sentEvent(sid))).body.outcome, 'kept:paid')
    assert.equal((await deliver(w, 'east_meadow', S.processing(sid))).body.outcome, 'kept:paid')
    assert.equal(status(w, TEST_KEY), 'paid')
  })

  test('the same event delivered twice (Stripe retries) gives the same end state', async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    const ev = w.stripe.east_meadow.paid(sid, PAID_AT)
    await deliver(w, 'east_meadow', ev)
    const again = await deliver(w, 'east_meadow', ev)
    assert.equal(again.body.outcome, 'kept:paid')
    assert.equal(w.at.invoice(TEST_KEY).fields['Amount Paid'], 1100)
  })

  test('after sending, the row leaves the "due to go out" list', async () => {
    const w = world()
    await sendAndPayTest(w)
    assert.equal(preview(w, '2026-12-16').rows.find(r => r.runKey === TEST_KEY), undefined)
  })
})

// =====================================================================
describe('T2 same Run Key sent twice creates nothing new', () => {
  test('pressing Send again later: skipped, still one row and one Stripe invoice', async () => {
    const w = world()
    await sendAndPayTest(w)
    const r = await send(w, [TEST_KEY], '2026-12-16')
    assert.equal(r.results[0].status, 'skipped')
    assert.equal(w.at.data.invoices.length, 1)
    assert.equal(w.stripe.east_meadow.allInvoices().length, 1)
  })

  test('the same Run Key twice in one request goes out once', async () => {
    const w = world()
    const r = await send(w, [TEST_KEY, TEST_KEY], '2026-12-15')
    assert.equal(r.results.length, 1)
    assert.equal(w.stripe.east_meadow.allInvoices().length, 1)
    assert.equal(w.stripe.east_meadow.items.length, 1)
  })

  test('a send that died after Stripe finalized the invoice: no second invoice; row waits under Open invoices', async () => {
    const w = world()
    const S = w.stripe.east_meadow
    S.invoices.sendInvoice = async () => { throw new Error('network dropped') }
    const first = await send(w, [TEST_KEY], '2026-12-15')
    assert.equal(first.results[0].ok, false)
    const li = w.at.invoice(TEST_KEY).fields
    assert.equal(li.Status, 'draft')
    assert.ok(li['Stripe Invoice ID'], 'row links the Stripe invoice so it shows under Open invoices')
    assert.match(li['Failure Reason'], /network dropped/)

    // It is not offered again under "Due to go out", and a forced resend makes nothing new.
    assert.equal(preview(w, '2026-12-15').rows.find(r => r.runKey === TEST_KEY), undefined)
    const again = await send(w, [TEST_KEY], '2026-12-15')
    assert.equal(again.results[0].status, 'skipped')
    assert.equal(w.at.data.invoices.length, 1)
    assert.equal(S.allInvoices().length, 1)
  })

  test('a send that died after finalizing can be finished with one tap in the portal', { todo: 'small gap: today you open that invoice in Stripe and press Send there' }, async () => {
    const w = world()
    const S = w.stripe.east_meadow
    const realSend = S.invoices.sendInvoice
    S.invoices.sendInvoice = async () => { throw new Error('network dropped') }
    await send(w, [TEST_KEY], '2026-12-15')
    S.invoices.sendInvoice = realSend
    const retry = await send(w, [TEST_KEY], '2026-12-15')
    assert.equal(retry.results[0].ok, true)
  })

  test('a send that died before Stripe was reached reuses its Airtable draft on retry', async () => {
    const w = world()
    w.keysSet.delete('east_meadow')
    // Key missing: nothing written at all.
    const none = await send(w, [TEST_KEY], '2026-12-15')
    assert.match(none.results[0].error, /Stripe key not set/)
    assert.equal(w.at.data.invoices.length, 0)

    w.keysSet.add('east_meadow')
    const S = w.stripe.east_meadow
    const realList = S.customers.list
    S.customers.list = async () => { throw new Error('Stripe 500') }
    await send(w, [TEST_KEY], '2026-12-15')
    assert.equal(w.at.data.invoices.length, 1)
    assert.equal(S.allInvoices().length, 0)

    S.customers.list = realList
    const row = preview(w, '2026-12-15').rows.find(r => r.runKey === TEST_KEY)
    assert.ok(row.resumeDraftId, 'preview offers to reuse the draft')
    const retry = await send(w, [TEST_KEY], '2026-12-15')
    assert.equal(retry.results[0].ok, true)
    assert.equal(w.at.data.invoices.length, 1)
    assert.equal(S.allInvoices().length, 1)
  })

  test('two tabs sending at once with Stripe search lagging: Stripe idempotency still stops a second invoice', async () => {
    const w = world()
    const stale = w.at.snapshot() // both tabs loaded before either sent
    w.stripe.east_meadow.searchIndexLags = true
    await send(w, [TEST_KEY], '2026-12-15', { data: stale })
    await send(w, [TEST_KEY], '2026-12-15', { data: stale })
    assert.equal(w.stripe.east_meadow.allInvoices().length, 1)
    assert.equal(w.stripe.east_meadow.allInvoices()[0].total, 110000)
  })

  test('two tabs sending at once leave only one Lease Invoice row', { todo: 'small gap: a second tab with an old preview adds a second Airtable row for the same Run Key (Stripe still has one invoice). Send is disabled while sending, so one tab is safe.' }, async () => {
    const w = world()
    const stale = w.at.snapshot()
    await send(w, [TEST_KEY], '2026-12-15', { data: stale })
    await send(w, [TEST_KEY], '2026-12-15', { data: stale })
    assert.equal(w.at.data.invoices.filter(r => r.fields['Run Key'] === TEST_KEY).length, 1)
  })
})

// =====================================================================
describe('T3 failed ACH payment', () => {
  test('payment_failed marks the row failed with a reason; it is not offered for re-send', async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    const S = w.stripe.east_meadow
    await deliver(w, 'east_meadow', S.processing(sid))
    const r = await deliver(w, 'east_meadow', S.paymentFailed(sid))
    assert.equal(r.body.outcome, 'updated:failed')
    assert.equal(status(w, TEST_KEY), 'failed')
    assert.ok(w.at.invoice(TEST_KEY).fields['Failure Reason'])
    assert.equal(preview(w, '2026-12-16').rows.find(x => x.runKey === TEST_KEY), undefined)
  })

  test('tenant pays again from the same invoice link: failed -> processing -> paid', async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    const S = w.stripe.east_meadow
    await deliver(w, 'east_meadow', S.paymentFailed(sid))
    await deliver(w, 'east_meadow', S.processing(sid))
    assert.equal(status(w, TEST_KEY), 'processing')
    await deliver(w, 'east_meadow', S.paid(sid, PAID_AT))
    assert.equal(status(w, TEST_KEY), 'paid')
  })

  test('Failure Reason says why the bank refused (e.g. insufficient funds)', { todo: 'phase 2: the code reads last_finalization_error, which is empty for a bank failure, so the row says "Payment failed". The bank reason is on the payment attempt.' }, async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    await deliver(w, 'east_meadow', w.stripe.east_meadow.paymentFailed(sid))
    assert.match(w.at.invoice(TEST_KEY).fields['Failure Reason'], /insufficient/i)
  })

  test('a failed payment drafts the returned payment fee from the unit', { todo: PHASE2 }, () => {
    assert.fail('Returned Payment Fee is stored on Rental Units but nothing reads it yet')
  })
})

// =====================================================================
describe('T4 late rent (5-day grace, $55 fee, 10% cap)', () => {
  test('fee is the smaller of $55 and 10% of the rent past due', () => {
    assert.equal(lateFeeCents(110000, 55, 10), 5500) // $1,100 rent: $55
    assert.equal(lateFeeCents(168500, 55, 10), 5500) // Kingwood $1,685: $55
    assert.equal(lateFeeCents(47500, 55, 10), 4750) // a $475 installment: capped at $47.50
    assert.equal(lateFeeCents(30000, 55, 10), 3000) // $300 left: capped at $30
  })

  test('due date is grace day 1: due the 23rd, late after the 27th (fee date the 28th)', () => {
    assert.equal(lateFeeDate('2026-11-23', 5), '2026-11-28')
    assert.equal(lateFeeDate('2026-12-24', 5), '2026-12-29')
  })

  test('Kingwood preview row carries its late fee date and amount', () => {
    const row = preview(world(), '2026-12-15').rows.find(r => r.runKey === KING_KEY)
    assert.equal(row.lateFeeDate, '2026-12-24')
    assert.equal(row.lateFeeCents, 5500)
  })

  test('today an unpaid invoice past grace just stays "open" (no Past Due, no fee)', async () => {
    const w = world()
    await sendAndPayTest(w)
    assert.equal(status(w, TEST_KEY), 'open')
    // Nothing in preview/send/webhook looks at the calendar after sending.
    assert.equal(preview(w, '2026-12-30').rows.some(r => r.runKey.startsWith('recSchedTest00001') && r.dueDate === '2026-12-24'), false)
  })

  test('Sunday rule: last grace day on a Sunday moves to Monday', { todo: PHASE2 }, () => {
    // Due Wed Jan 20, 2027: grace days Jan 20-24, and Jan 24 is a Sunday,
    // so the lease gives through Monday Jan 25 and the fee date is Jan 26.
    assert.equal(lateFeeDate('2027-01-20', 5), '2027-01-26')
  })

  test('a daily job marks open or failed invoices Past Due after grace', { todo: PHASE2 }, () => {
    const src = readFileSync(new URL('../supabase/functions/rent-invoices/index.ts', import.meta.url), 'utf8')
    assert.match(src, /action === 'daily'/)
  })

  test('Past Due makes a draft "Late fee" invoice for Thomas to send or skip', { todo: PHASE2 }, () => {
    assert.fail('no late fee draft code yet')
  })

  test('payment plan installments use Late Fee Override ($45) instead of the unit fee', { todo: PHASE2 }, () => {
    const row = preview(world(), '2026-12-15').rows.find(r => r.runKey === DYER19_KEY)
    assert.equal(row.lateFeeCents, 4500)
  })
})

// =====================================================================
describe('T5 195 Kingwood goes to the Shepard Holdings account', () => {
  test('preview: $1,685 (rent + dog) due Dec 19, shepard_holdings, straight from the lease', () => {
    const row = preview(world(), '2026-12-15').rows.find(r => r.runKey === KING_KEY)
    assert.equal(row.account, 'shepard_holdings')
    assert.equal(row.accountName, 'Shepard Holdings')
    assert.equal(row.cents, 168500)
    assert.deepEqual(row.problems, [])
  })

  test('send makes the invoice only in Shepard Holdings, with a customer made there', async () => {
    const w = world()
    const r = await send(w, [KING_KEY], '2026-12-15')
    assert.equal(r.results[0].ok, true, r.results[0].error)
    assert.equal(w.stripe.shepard_holdings.allInvoices().length, 1)
    assert.equal(w.stripe.east_meadow.allInvoices().length, 0)
    assert.equal(w.stripe.east_meadow.calls.length, 0)
    const inv = w.stripe.shepard_holdings.allInvoices()[0]
    assert.equal(inv.total, 168500)
    // The East Meadow customer ID isn't valid in this account, so a new one is made and saved.
    assert.ok(inv.customer.startsWith('cus_shepard_holdings'))
    assert.equal(w.at.data.tenants.find(t => t.id === 'recDillan0000001').fields['Stripe Customer ID'], inv.customer)
    assert.equal(w.at.invoice(KING_KEY).fields['Stripe Account'], 'Shepard Holdings')
  })

  test('its webhook (?account=shepard_holdings, own secret) marks it paid', async () => {
    const w = world()
    await send(w, [KING_KEY], '2026-12-15')
    const sid = stripeIdOf(w, KING_KEY)
    const r = await deliver(w, 'shepard_holdings', w.stripe.shepard_holdings.paid(sid, PAID_AT))
    assert.equal(r.status, 200)
    assert.equal(status(w, KING_KEY), 'paid')
    assert.equal(w.at.invoice(KING_KEY).fields['Amount Paid'], 1685)
  })

  test('a Shepard Holdings event sent to the East Meadow URL is refused (400, nothing written)', async () => {
    const w = world()
    await send(w, [KING_KEY], '2026-12-15')
    const ev = w.stripe.shepard_holdings.paid(stripeIdOf(w, KING_KEY), PAID_AT)
    const header = signStripe(JSON.stringify(ev), TEST_SECRETS.STRIPE_SHEPARD_HOLDINGS_WEBHOOK_SECRET)
    const before = w.at.writes.length
    const r = await deliver(w, 'east_meadow', ev, { header })
    assert.equal(r.status, 400)
    assert.equal(w.at.writes.length, before)
    assert.equal(status(w, KING_KEY), 'open')
  })

  test('no Shepard Holdings key: clear error and no Airtable row', async () => {
    const w = world()
    w.keysSet.delete('shepard_holdings')
    const r = await send(w, [KING_KEY], '2026-12-15')
    assert.match(r.results[0].error, /Stripe key not set/)
    assert.equal(w.at.data.invoices.length, 0)
  })
})

// =====================================================================
describe('T6 589 Dyer payment plan: two $475 invoices a month', () => {
  test('Dec 15: only the 19th installment is due to go out, as its own $475 invoice', () => {
    const rows = preview(world(), '2026-12-15').rows.filter(r => r.leaseId === 'recLeaseDyer00001')
    assert.equal(rows.length, 1)
    assert.equal(rows[0].runKey, DYER19_KEY)
    assert.equal(rows[0].cents, 47500)
    assert.equal(rows[0].lines[0].name, 'Your share of December rent, 589 Dyer Cemetery Rd ($475.00 of $950.00)')
  })

  test('Dec 22: the Jan 1 installment comes up 10 days ahead, with its own Run Key', () => {
    const rows = preview(world(), '2026-12-22').rows.filter(r => r.leaseId === 'recLeaseDyer00001')
    assert.deepEqual(rows.map(r => [r.runKey, r.cents]), [[DYER01_KEY, 47500]])
  })

  test('both installments go out as two separate Stripe invoices that add up to $950', async () => {
    const w = world()
    await send(w, [DYER19_KEY], '2026-12-15')
    await send(w, [DYER01_KEY], '2026-12-22')
    const inv = w.stripe.east_meadow.allInvoices()
    assert.equal(inv.length, 2)
    assert.deepEqual(inv.map(i => i.total), [47500, 47500])
    assert.deepEqual(inv.map(i => i.metadata.run_key).sort(), [DYER01_KEY, DYER19_KEY].sort())
    assert.equal(inv[0].customer, inv[1].customer, 'same payer, same Stripe customer')
  })

  test('if the installments no longer add up to the lease total, nothing can be sent', async () => {
    const w = world(d => { d.schedule.find(s => s.id === 'recSchedDyer19001').fields['Share Value'] = 500 })
    const row = preview(w, '2026-12-15').rows.find(r => r.runKey === DYER19_KEY)
    assert.match(row.problems.join(), /Fixed shares add up to \$975\.00 but the lease total is \$950\.00/)
    const r = await send(w, [DYER19_KEY], '2026-12-15')
    assert.equal(r.results[0].status, 'skipped')
    assert.equal(w.stripe.east_meadow.calls.length, 0)
  })

  test('each installment gets its own grace period and a $45 fee', { todo: PHASE2 }, () => {
    assert.fail('late fees per installment come with the phase 2 late fee drafts')
  })
})

// =====================================================================
describe('T7 refunds and disputes', () => {
  async function paidWorld() {
    const w = world()
    const sid = await sendAndPayTest(w)
    await deliver(w, 'east_meadow', w.stripe.east_meadow.paid(sid, PAID_AT))
    return { w, sid }
  }

  test('a refund marks the row refunded', async () => {
    const { w, sid } = await paidWorld()
    const r = await deliver(w, 'east_meadow', w.stripe.east_meadow.refunded(sid))
    assert.equal(r.body.outcome, 'updated:refunded')
    assert.equal(status(w, TEST_KEY), 'refunded')
  })

  test('a partial refund also shows as refunded today (the row does not show how much)', async () => {
    const { w, sid } = await paidWorld()
    await deliver(w, 'east_meadow', w.stripe.east_meadow.refunded(sid, { amount: 5500 }))
    assert.equal(status(w, TEST_KEY), 'refunded')
  })

  test('a dispute is traced from the charge back to the invoice in the right account', async () => {
    const { w, sid } = await paidWorld()
    const r = await deliver(w, 'east_meadow', w.stripe.east_meadow.disputed(sid))
    assert.equal(r.body.outcome, 'updated:disputed')
    assert.equal(status(w, TEST_KEY), 'disputed')
    assert.ok(w.stripe.east_meadow.calls.includes('charges.retrieve'))
  })

  test('Kingwood dispute is looked up in Shepard Holdings, not East Meadow', async () => {
    const w = world()
    await send(w, [KING_KEY], '2026-12-15')
    const sid = stripeIdOf(w, KING_KEY)
    await deliver(w, 'shepard_holdings', w.stripe.shepard_holdings.paid(sid, PAID_AT))
    await deliver(w, 'shepard_holdings', w.stripe.shepard_holdings.disputed(sid))
    assert.equal(status(w, KING_KEY), 'disputed')
    assert.equal(w.stripe.east_meadow.calls.includes('charges.retrieve'), false)
  })

  test('a voided invoice shows as void and frees the Run Key to send again', async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    await deliver(w, 'east_meadow', w.stripe.east_meadow.voided(sid))
    assert.equal(status(w, TEST_KEY), 'void')
    assert.ok(preview(w, '2026-12-16').rows.find(r => r.runKey === TEST_KEY))
  })

  test('failed, refunded, disputed and past due send Thomas a push alert', { todo: PHASE2 }, () => {
    const src = readFileSync(new URL('../supabase/functions/stripe-rent-webhook/index.ts', import.meta.url), 'utf8')
    assert.match(src, /send-push-notification|notify\(/)
  })
})

// =====================================================================
describe('T8 invoices without the rent metadata are left alone', () => {
  test('a hand-made invoice paid in the dashboard: ignored, nothing written', async () => {
    const w = world()
    await sendAndPayTest(w)
    const hand = w.stripe.east_meadow.addHandMadeInvoice({ total: 122500 })
    const before = w.at.writes.length
    const r = await deliver(w, 'east_meadow', w.stripe.east_meadow.event('invoice.paid', { ...hand, status: 'paid', amount_paid: 122500 }))
    assert.equal(r.status, 200)
    assert.equal(r.body.outcome, 'ignored')
    assert.equal(w.at.writes.length, before)
  })

  test('a Happy Cuts invoice event (source happy_cuts_portal) is ignored', async () => {
    const w = world()
    const r = await deliver(w, 'east_meadow', w.stripe.east_meadow.event('invoice.paid', { id: 'in_hc_1', status: 'paid', amount_paid: 4500, metadata: { source: 'happy_cuts_portal', airtable_mow_id: 'recMow' } }))
    assert.equal(r.body.outcome, 'ignored')
    assert.equal(w.at.writes.length, 0)
  })

  test('processing or refund events for a hand-made invoice are ignored', async () => {
    const w = world()
    const hand = w.stripe.east_meadow.addHandMadeInvoice()
    const S = w.stripe.east_meadow
    assert.equal((await deliver(w, 'east_meadow', S.processing(hand.id))).body.outcome, 'ignored')
    assert.equal((await deliver(w, 'east_meadow', S.event('charge.refunded', { id: 'ch_x', invoice: hand.id }))).body.outcome, 'ignored')
    assert.equal(w.at.writes.length, 0)
  })

  test('an old Lease Invoice row with a Stripe ID but no Run Key (Feb 2025 tests) is not touched', async () => {
    const w = world(d => { d.invoices.push(rec('recOldTest0000001', { 'Stripe Invoice ID': 'in_old_2025', Status: 'open' })) })
    const r = await deliver(w, 'east_meadow', w.stripe.east_meadow.event('charge.refunded', { id: 'ch_old', invoice: 'in_old_2025' }))
    assert.equal(r.body.outcome, 'ignored')
    assert.equal(w.at.writes.length, 0)
  })

  test('an event type it does not handle is ignored with 200', async () => {
    const w = world()
    const r = await deliver(w, 'east_meadow', w.stripe.east_meadow.event('customer.created', { id: 'cus_1' }))
    assert.equal(r.status, 200)
    assert.equal(r.body.outcome, 'ignored')
  })
})

// =====================================================================
describe('T9 webhook signature checks', () => {
  async function paidEvent() {
    const w = world()
    const sid = await sendAndPayTest(w)
    return { w, ev: w.stripe.east_meadow.paid(sid, PAID_AT) }
  }

  test('a correctly signed event is accepted', async () => {
    const { w, ev } = await paidEvent()
    assert.equal((await deliver(w, 'east_meadow', ev)).status, 200)
  })

  test('body changed after signing: 400, nothing written', async () => {
    const { w, ev } = await paidEvent()
    const before = w.at.writes.length
    const tampered = JSON.stringify({ ...ev, data: { object: { ...ev.data.object, amount_paid: 1 } } })
    const r = await deliver(w, 'east_meadow', ev, { body: tampered })
    assert.equal(r.status, 400)
    assert.equal(w.at.writes.length, before)
  })

  test('signed with the wrong secret: 400', async () => {
    const { w, ev } = await paidEvent()
    assert.equal((await deliver(w, 'east_meadow', ev, { secret: 'whsec_someone_else' })).status, 400)
  })

  test('replayed with an old timestamp (over 5 minutes): 400', async () => {
    const { w, ev } = await paidEvent()
    const r = await deliver(w, 'east_meadow', ev, { signedAt: Math.floor(Date.now() / 1000) - 3600 })
    assert.equal(r.status, 400)
  })

  test('no Stripe-Signature header: 400', async () => {
    const { w, ev } = await paidEvent()
    assert.equal((await deliver(w, 'east_meadow', ev, { header: null })).status, 400)
  })

  test('unknown ?account= (e.g. happy_cuts): 400', async () => {
    const { w, ev } = await paidEvent()
    assert.equal((await deliver(w, 'happy_cuts', ev, { header: 'x' })).status, 400)
  })

  test('webhook secret not set in Supabase: 400, so Stripe shows the failure', async () => {
    const { w, ev } = await paidEvent()
    const r = await handleWebhookRequest({
      method: 'POST', account: 'east_meadow', rawBody: JSON.stringify(ev), signature: 'x',
      getSecret: () => '', verify: verifyStripe, deps: w.at.webhookDeps(w.stripe, 'east_meadow'),
    })
    assert.equal(r.status, 400)
  })

  test('GET instead of POST: 405', async () => {
    const { w, ev } = await paidEvent()
    assert.equal((await deliver(w, 'east_meadow', ev, { method: 'GET' })).status, 405)
  })
})

// =====================================================================
describe('T10 Happy Cuts invoicing is separate and untouched', () => {
  test('a property set to the Happy Cuts account is never billed for rent', () => {
    const w = world(d => { d.properties.find(p => p.id === 'recProp182000001').fields['Stripe Account'] = 'Happy Cuts' })
    const row = preview(w, '2026-12-15').rows.find(r => r.runKey === TEST_KEY)
    assert.ok(row.problems.includes('Stripe account "Happy Cuts" is not set up for rent'))
  })

  test('rent code and Happy Cuts code do not import each other', () => {
    const read = p => readFileSync(new URL(`../supabase/functions/${p}`, import.meta.url), 'utf8')
    for (const f of ['_shared/rentSend.js', '_shared/rentWebhook.js', '_shared/rentPreview.js', 'rent-invoices/index.ts', 'stripe-rent-webhook/index.ts']) {
      const src = read(f)
      assert.doesNotMatch(src, /create-stripe-invoice|stripe-webhook\/|mark-invoice-paid|HAPPY_CUTS/, f)
    }
    for (const f of ['create-stripe-invoice/index.ts', 'stripe-webhook/index.ts', 'mark-invoice-paid/index.ts']) {
      const src = read(f)
      assert.doesNotMatch(src, /rentSend|rentWebhook|rentPreview|rentMath|shep_portal_rent/, f)
    }
  })

  test('Happy Cuts keeps its own key and webhook secret names', () => {
    const hc = readFileSync(new URL('../supabase/functions/stripe-webhook/index.ts', import.meta.url), 'utf8')
    assert.match(hc, /STRIPE_HAPPY_CUTS_KEY/)
    assert.match(hc, /STRIPE_HAPPY_CUTS_WEBHOOK_SECRET/)
  })
})

// =====================================================================
describe('T11 webhook endpoint API version', () => {
  // The code reads `invoice` off PaymentIntent and Charge events. Stripe removed
  // that field in API 2025-03-31.basil, so the endpoint must stay on 2024-12-18.acacia
  // (the version the code pins) until the code is updated.
  test('on 2024-12-18.acacia, processing and refund events find the invoice', async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    assert.equal((await deliver(w, 'east_meadow', w.stripe.east_meadow.processing(sid))).body.outcome, 'updated:processing')
  })

  test('on basil or newer, those events would be dropped (this is why the endpoint version matters)', async () => {
    const w = world()
    const sid = await sendAndPayTest(w)
    const S = w.stripe.east_meadow
    assert.equal((await deliver(w, 'east_meadow', S.processing(sid, { basil: true }))).body.outcome, 'ignored')
    await deliver(w, 'east_meadow', S.paid(sid, PAID_AT))
    assert.equal((await deliver(w, 'east_meadow', S.refunded(sid, { basil: true }))).body.outcome, 'ignored')
    assert.equal(status(w, TEST_KEY), 'paid')
  })
})

// =====================================================================
describe('T12 test-run safety on the real 182 Virginia lease', () => {
  test('only Billing On leases are billed: turning it off removes every row for that lease', () => {
    const w = world(d => { d.leases.find(l => l.id === 'recLease182000001').fields['Billing On'] = false })
    assert.equal(preview(w, '2026-12-15').rows.some(r => r.leaseId === 'recLease182000001'), false)
  })

  test('while the TEST row is active, the real tenants are not billed for that lease', () => {
    const rows = preview(world(), '2026-12-15').rows.filter(r => r.leaseId === 'recLease182000001')
    assert.deepEqual(rows.map(r => r.payerName), ['TEST PAYER - Thomas (Stripe test mode)'])
  })

  test('a leftover test invoice blocks the real invoice for the same lease and due date until it is voided', async () => {
    const w = world()
    await sendAndPayTest(w)
    // Test done: turn the TEST row off. The lease now bills from the lease itself.
    w.at.data.schedule.find(s => s.id === 'recSchedTest00001').fields.Active = false
    const blocked = preview(w, '2026-12-15').rows.find(r => r.runKey === 'recLease182000001:2026-12-24')
    assert.equal(blocked, undefined, 'the test invoice counts as this month already billed')

    w.at.invoice(TEST_KEY).fields.Status = 'void'
    const freed = preview(w, '2026-12-15').rows.find(r => r.runKey === 'recLease182000001:2026-12-24')
    assert.ok(freed)
    assert.equal(freed.payerName, 'Tristan Smith')
  })
})
