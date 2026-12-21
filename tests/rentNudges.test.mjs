import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nudgeStage, buildNudgeDrafts, composeNudge } from '../supabase/functions/_shared/rentNudges.js'

const rec = (id, fields) => ({ id, fields })
const base = (inv = {}, over = {}) => ({
  invoices: [rec('inv1', { Kind: 'Rent', Status: 'open', 'Due Date': '2027-01-19', 'Amount Due': 1685, 'Run Key': 'k', 'Stripe Hosted URL': 'https://pay.example/x', 'Lease Agreements': ['L'], Tenant: ['T'], ...inv })],
  leases: [rec('L', { Property: ['U'], 'Tenant Management': ['T'] })],
  units: [rec('U', { Property: ['P'], 'Grace Period Days': 5, 'Late Fee Amount': 55, 'Late Fee Cap Percent': 10 })],
  tenants: [rec('T', { Name: 'Dillan Bouldin', 'Phone number': '555-0100', 'OK to Text': true, Email: 'dillan@example.com' })],
  properties: [rec('P', { Address: '195 Kingwood Dr' })],
  existing: [], pending: [], ...over
})

test('stages: nothing before day 3, friendly days 3-4, firm from day 5', () => {
  assert.equal(nudgeStage('2027-01-19', '2027-01-21'), null)
  assert.equal(nudgeStage('2027-01-19', '2027-01-22'), 'friendly')
  assert.equal(nudgeStage('2027-01-19', '2027-01-23'), 'friendly')
  assert.equal(nudgeStage('2027-01-19', '2027-01-24'), 'firm')
  assert.equal(nudgeStage('2027-01-19', '2027-02-10'), 'firm')
})

test('day 3 drafts a friendly text with the pay link and no fee talk', () => {
  const { drafts } = buildNudgeDrafts({ ...base(), today: '2027-01-22' })
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].stage, 'friendly')
  assert.match(drafts[0].body, /^Hi Dillan,/)
  assert.match(drafts[0].body, /\$1,685\.00/)
  assert.match(drafts[0].body, /https:\/\/pay\.example\/x/)
  assert.doesNotMatch(drafts[0].body, /late fee/i)
})

test('day 5 drafts a firm text naming the lease late fee (smaller of $55 and 10%)', () => {
  const { drafts } = buildNudgeDrafts({ ...base(), today: '2027-01-24' })
  assert.equal(drafts[0].stage, 'firm')
  assert.equal(drafts[0].late_fee_cents, 5500)
  assert.match(drafts[0].body, /\$55\.00 late fee/)
  assert.match(drafts[0].body, /now applies/)
})

test('grace longer than 5 days says the fee applies if not received by its date', () => {
  const d = base({}, { units: [rec('U', { Property: ['P'], 'Grace Period Days': 7, 'Late Fee Amount': 55 })] })
  const { drafts } = buildNudgeDrafts({ ...d, today: '2027-01-24' })
  assert.match(drafts[0].body, /if it is not received by Jan 26/)
})

test('no duplicate drafts for a stage that already exists', () => {
  const { drafts } = buildNudgeDrafts({ ...base(), existing: [{ lease_invoice_id: 'inv1', stage: 'friendly' }], today: '2027-01-22' })
  assert.equal(drafts.length, 0)
})

test('paid, processing, void and non-rent invoices get no drafts', () => {
  for (const status of ['paid', 'processing', 'void', 'draft']) {
    assert.equal(buildNudgeDrafts({ ...base({ Status: status }), today: '2027-02-01' }).drafts.length, 0, status)
  }
  assert.equal(buildNudgeDrafts({ ...base({ Kind: 'Late Fee' }), today: '2027-02-01' }).drafts.length, 0)
})

test('pending drafts are cancelled once the invoice is paid or paying', () => {
  const pending = [{ lease_invoice_id: 'inv1' }]
  assert.deepEqual(buildNudgeDrafts({ ...base({ Status: 'paid' }), pending, today: '2027-02-01' }).cancelIds, ['inv1'])
  assert.deepEqual(buildNudgeDrafts({ ...base({ Status: 'processing' }), pending, today: '2027-02-01' }).cancelIds, ['inv1'])
  assert.deepEqual(buildNudgeDrafts({ ...base({ Status: 'open' }), pending, today: '2027-02-01' }).cancelIds, [])
})

test('warnings: missing email and missing late fee on firm stage', () => {
  const d = base({}, {
    tenants: [rec('T', { Name: 'Dillan' })],
    units: [rec('U', { Property: ['P'] })]
  })
  const { drafts } = buildNudgeDrafts({ ...d, today: '2027-01-24' })
  assert.equal(drafts[0].warnings.length, 2)
  assert.doesNotMatch(drafts[0].body, /late fee/i)
})

test('compose omits the link when the invoice has no hosted URL', () => {
  const b = composeNudge({ stage: 'friendly', name: 'Sam Lee', address: '1 A St', amountCents: 100000, dueDate: '2027-01-05', today: '2027-01-08' })
  assert.doesNotMatch(b, /pay here/)
})

test('drafts are emails: subject and email set, phone only when OK to text', () => {
  const { drafts } = buildNudgeDrafts({ ...base(), today: '2027-01-22' })
  assert.equal(drafts[0].email, 'dillan@example.com')
  assert.equal(drafts[0].subject, 'Rent reminder - 195 Kingwood Dr')
  assert.equal(drafts[0].phone, '555-0100')
  assert.equal(drafts[0].tenant_id, 'T')
  const firm = buildNudgeDrafts({ ...base(), today: '2027-01-24' }).drafts[0]
  assert.equal(firm.subject, 'Late rent notice - 195 Kingwood Dr')
  const noText = base({}, { tenants: [rec('T', { Name: 'Dillan', 'Phone number': '555-0100', Email: 'd@x.com' })] })
  assert.equal(buildNudgeDrafts({ ...noText, today: '2027-01-22' }).drafts[0].phone, '')
})

test('tenant switched off: no draft, and pending drafts are cancelled', () => {
  const r = buildNudgeDrafts({ ...base(), optOuts: ['T'], pending: [{ lease_invoice_id: 'inv1' }], today: '2027-01-24' })
  assert.equal(r.drafts.length, 0)
  assert.deepEqual(r.cancelIds, ['inv1'])
})

test('switch is per tenant: other tenants still get drafts', () => {
  const r = buildNudgeDrafts({ ...base(), optOuts: ['someone-else'], today: '2027-01-24' })
  assert.equal(r.drafts.length, 1)
})
