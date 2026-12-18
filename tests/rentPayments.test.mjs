import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leaseInvoicesToPayments } from '../supabase/functions/_shared/rentPayments.js'

const leases = [{ id: 'recL', fields: { Property: ['recUnit'] } }]
const inv = (id, fields) => ({ id, fields: { 'Lease Agreements': ['recL'], Kind: 'Rent', 'Due Date': '2026-12-24', 'Amount Due': 1100, ...fields } })

test('maps statuses to the legacy vocabulary and unit link', () => {
  const out = leaseInvoicesToPayments([
    inv('a', { Status: 'open' }), inv('b', { Status: 'processing' }), inv('c', { Status: 'paid' }),
    inv('d', { Status: 'draft' }), inv('e', { Status: 'void' }), inv('f', { Status: 'failed' }),
    inv('g', { Status: 'open', Kind: 'Late Fee' }), inv('h', { Status: 'weird' })
  ], leases)
  assert.deepEqual(out.map(o => o.fields.Status), ['Open', 'Payment on process', 'Paid', 'Voided', 'Open'])
  assert.deepEqual(out[0].fields.Property, ['recUnit'])
  assert.equal(out[0].fields.Amount, 1100)
  assert.equal(out[0].fields['Month Due'], 'December 2026')
})

test('unknown lease gives empty property list, not a crash', () => {
  const out = leaseInvoicesToPayments([inv('a', { Status: 'open', 'Lease Agreements': ['recX'] })], leases)
  assert.deepEqual(out[0].fields.Property, [])
})
