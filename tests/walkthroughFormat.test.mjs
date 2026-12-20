import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeWalkthrough, sortNewestFirst } from '../src/lib/walkthroughFormat.js'

test('deal record: range, links and flags', () => {
  const w = normalizeWalkthrough({ id: 'r1', fields: { Name: '46 S Harris - Deal', Type: 'Deal walkthrough', Status: 'Needs review', Property: ['recP'], 'Repair Total Low': 7000, 'Repair Total High': 9000, 'Repair List': 'x' } })
  assert.equal(w.isDeal, true)
  assert.deepEqual(w.repairRange, { low: 7000, high: 9000 })
  assert.deepEqual(w.propertyIds, ['recP'])
})

test('turnover record: slots and frame links split into lines, no range', () => {
  const w = normalizeWalkthrough({ id: 'r2', fields: { Type: 'Rental turnover', 'Showing Slots': 'Thu Dec 24, 5:30 PM\nFri Dec 25, 5:30 PM', 'Frame Links': 'Kitchen: Bright https://x\n\n' } })
  assert.equal(w.showingSlots.length, 2)
  assert.equal(w.frameLinks.length, 1)
  assert.equal(w.repairRange, null)
  assert.equal(w.propertyIds.length, 0)
})

test('newest first, missing dates last', () => {
  const l = sortNewestFirst([{ id: 'a', processedAt: '2026-12-01' }, { id: 'b', processedAt: '2026-12-20' }, { id: 'c', processedAt: '' }])
  assert.deepEqual(l.map(x => x.id), ['b', 'a', 'c'])
})
