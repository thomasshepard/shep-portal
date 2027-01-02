import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { buildPreview } from '../supabase/functions/_shared/rentPreview.js'
import { dueDayFromStartDate, leaseNextDue, lateFeeDate, lateFeeCents, leaseLines } from '../supabase/functions/_shared/rentLease.js'

const rec = (id, fields) => ({ id, fields })

const data = (over = {}) => ({
  schedule: [],
  lineItems: [],
  leases: [
    rec('recKing', { Status: 'Open', 'Billing On': true, 'Start Date': '2026-06-19', 'End Date': '2027-06-18', 'Rent Amount': 1650, 'Pet Rent': 35, Property: ['recUnitK'], 'Tenant Management': ['recDillan'] }),
    rec('recDyer', { Status: 'Open', 'Billing On': false, 'Start Date': '2025-11-13', 'Rent Amount': 965, 'Pet Rent': 35, Property: ['recUnitD'], 'Tenant Management': ['recDillan'] }),
    rec('recOld', { Status: 'Closed', 'Billing On': true, 'Start Date': '2025-01-05', 'Rent Amount': 900, Property: ['recUnitK'], 'Tenant Management': ['recDillan'] }),
    rec('recNoUnitTerms', { Status: 'Open', 'Billing On': true, 'Start Date': '2026-01-31', 'Rent Amount': 1000, Property: ['recUnitN'], 'Tenant Management': ['recDillan'] })
  ],
  tenants: [rec('recDillan', { Name: 'Dillan', Email: 'd@example.com', 'Stripe Customer ID': 'cus_x' })],
  units: [
    rec('recUnitK', { Property: ['recPropK'], 'Grace Period Days': 5, 'Late Fee Amount': 55, 'Late Fee Cap Percent': 0.1 }),
    rec('recUnitD', { Property: ['recPropD'], 'Grace Period Days': 5, 'Late Fee Amount': 96, 'Late Fee Cap Percent': 0.1 }),
    rec('recUnitN', { Property: ['recPropK'] })
  ],
  properties: [
    rec('recPropK', { Address: '195 Kingwood Dr', 'Stripe Account': 'Shepard Holdings' }),
    rec('recPropD', { Address: '589 Dyer', 'Stripe Account': '' })
  ],
  invoices: [],
  ...over
})

// Airtable returns percent fields as fractions: 10% comes back as 0.1.
describe('lease-driven preview', () => {
  test('helpers', () => {
    assert.equal(dueDayFromStartDate('2026-06-19'), 19)
    assert.equal(dueDayFromStartDate(undefined), null)
    assert.equal(leaseNextDue(31, '2027-02-10'), '2027-02-28')
    assert.equal(lateFeeDate('2027-01-19', 5), '2027-01-24')
    assert.equal(lateFeeCents(168500, 55, 10), 5500)
    assert.equal(lateFeeCents(30000, 55, 10), 3000)
    assert.equal(lateFeeCents(100000, 55, null), 5500)
    assert.equal(lateFeeCents(100000, null, 10), null)
    assert.deepEqual(leaseLines(rec('x', { 'Rent Amount': 965, 'Pet Rent': 35 })).map(l => l.cents), [96500, 3500])
  })

  test('Kingwood: amount, due date, late-fee date from the lease, no schedule row', () => {
    const r = buildPreview(data(), '2027-01-09')
    const row = r.rows.find(x => x.leaseId === 'recKing')
    assert.ok(row)
    assert.equal(row.dueDate, '2027-01-19')
    assert.equal(row.cents, 168500)
    assert.equal(row.runKey, 'recKing:2027-01-19')
    assert.equal(row.scheduleId, null)
    assert.equal(row.account, 'shepard_holdings')
    assert.equal(row.lateFeeDate, '2027-01-24')
    assert.equal(row.lateFeeCents, 5500)
    assert.deepEqual(row.problems, [])
    assert.deepEqual(row.lines.map(l => l.name), ['Rent', 'Pet rent'])
  })

  test('not yet in send window, closed lease, and billing-off lease produce no rows', () => {
    const r = buildPreview(data(), '2027-01-01')
    assert.equal(r.rows.find(x => x.leaseId === 'recKing'), undefined)
    assert.equal(r.rows.find(x => x.leaseId === 'recOld'), undefined)
    assert.equal(r.rows.find(x => x.leaseId === 'recDyer'), undefined)
  })

  test('missing unit terms block the row and show in problems', () => {
    const r = buildPreview(data(), '2027-01-25')
    const row = r.rows.find(x => x.leaseId === 'recNoUnitTerms')
    assert.ok(row)
    assert.equal(row.dueDate, '2027-01-31')
    assert.ok(row.problems.some(p => p.includes('Grace period or late fee')))
  })

  test('existing invoice for the run key hides the derived row', () => {
    const d = data({ invoices: [rec('i', { 'Run Key': 'recKing:2027-01-19', Status: 'open', 'Stripe Invoice ID': 'in_1' })] })
    const r = buildPreview(d, '2027-01-09')
    assert.equal(r.rows.find(x => x.leaseId === 'recKing'), undefined)
  })

  test('a schedule-row invoice for the same lease and date hides the derived row', () => {
    const d = data({ invoices: [rec('i', { 'Run Key': 'recSch:2027-01-19', 'Lease Agreements': ['recKing'], 'Due Date': '2027-01-19', Status: 'paid', Kind: 'Rent', 'Amount Due': 1685, 'Stripe Invoice ID': 'in_1' })] })
    const r = buildPreview(d, '2027-01-09')
    assert.equal(r.rows.find(x => x.leaseId === 'recKing'), undefined)
  })

  test('a lease with an active schedule row is not also derived', () => {
    const d = data({ schedule: [rec('recSch', { Active: true, Lease: ['recKing'], Payer: ['recDillan'], 'Share Type': 'Full', 'Share Value': 100, 'Due Day': 19 })], lineItems: [] })
    const r = buildPreview(d, '2027-01-09')
    assert.equal(r.rows.filter(x => x.leaseId === 'recKing' && x.source === 'lease').length, 0)
  })

  test('readiness lists non-closed leases with five checks', () => {
    const r = buildPreview(data(), '2027-01-09')
    assert.equal(r.readiness.length, 3)
    const king = r.readiness.find(x => x.leaseId === 'recKing')
    assert.equal(king.ready, true)
    assert.equal(Object.keys(king.checks).length, 5)
    const dyer = r.readiness.find(x => x.leaseId === 'recDyer')
    assert.equal(dyer.ready, false)
    assert.equal(dyer.checks.stripeAccount.ok, false)
    assert.equal(dyer.billingOn, false)
  })
})
