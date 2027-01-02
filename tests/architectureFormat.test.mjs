import test from 'node:test'
import assert from 'node:assert/strict'
import { isMissingTable, sortEntries, validateEntry, svgDataUrl, fmtEntryDate, MAX_SVG_CHARS } from '../src/lib/architectureFormat.js'

test('sorts newest date first, then newest created', () => {
  const out = sortEntries([
    { id: 'a', entry_date: '2026-12-01', created_at: '1' },
    { id: 'b', entry_date: '2026-12-28', created_at: '1' },
    { id: 'c', entry_date: '2026-12-28', created_at: '2' },
  ])
  assert.deepEqual(out.map(x => x.id), ['c', 'b', 'a'])
})

test('validate: title, date, svg', () => {
  const ok = { title: 'x', entry_date: '2026-12-28', diagram_svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }
  assert.equal(validateEntry(ok), '')
  assert.equal(validateEntry({ ...ok, diagram_svg: '' }), '')
  assert.match(validateEntry({ ...ok, title: '  ' }), /Title/)
  assert.match(validateEntry({ ...ok, entry_date: '' }), /Date/)
  assert.match(validateEntry({ ...ok, diagram_svg: '<div>hi</div>' }), /SVG/)
  assert.match(validateEntry({ ...ok, diagram_svg: '<svg>' + 'a'.repeat(MAX_SVG_CHARS) }), /large/)
  assert.equal(validateEntry({ ...ok, diagram_svg: '<?xml version="1.0"?>\n<svg></svg>' }), '')
})

test('svg becomes an encoded data URL, never raw markup', () => {
  const url = svgDataUrl('<svg><script>alert(1)</script></svg>')
  assert.ok(url.startsWith('data:image/svg+xml;charset=utf-8,'))
  assert.ok(!url.includes('<'))
  assert.equal(svgDataUrl('  '), '')
})

test('date formatting', () => {
  assert.match(fmtEntryDate('2026-12-28'), /2026/)
  assert.equal(fmtEntryDate('bad'), '')
})

test('only a missing table counts as not set up', () => {
  assert.equal(isMissingTable({ code: 'PGRST205', message: 'x' }), true)
  assert.equal(isMissingTable({ code: '42P01' }), true)
  assert.equal(isMissingTable({ code: '42501', message: 'permission denied' }), false)
  assert.equal(isMissingTable(new Error('Failed to fetch')), false)
  assert.equal(isMissingTable(undefined), false)
})
