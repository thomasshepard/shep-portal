import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveActionUrl } from '../src/lib/actionUrl.js'

const BASE = '/shep-portal/'

test('root-relative hash routes keep the /shep-portal/ base path', () => {
  assert.deepEqual(resolveActionUrl('/#/happy-cuts', BASE), { href: '/shep-portal/#/happy-cuts', external: false })
  assert.deepEqual(resolveActionUrl('/#/workstreams?ws=abc', BASE), { href: '/shep-portal/#/workstreams?ws=abc', external: false })
  assert.deepEqual(resolveActionUrl('/#/tasks/rec123', BASE), { href: '/shep-portal/#/tasks/rec123', external: false })
})

test('other in-app forms map to the same hash route', () => {
  assert.equal(resolveActionUrl('#/chickens', BASE).href, '/shep-portal/#/chickens')
  assert.equal(resolveActionUrl('/shep-portal/#/chickens', BASE).href, '/shep-portal/#/chickens')
  assert.equal(resolveActionUrl('/messages/abc', BASE).href, '/shep-portal/#/messages/abc')
  assert.equal(resolveActionUrl('tasks/rec1', BASE).href, '/shep-portal/#/tasks/rec1')
  assert.equal(resolveActionUrl('/#/x', '/shep-portal').href, '/shep-portal/#/x')
})

test('external links stay as is and open in a new tab', () => {
  assert.deepEqual(resolveActionUrl('https://airtable.com/app1/tbl2', BASE), { href: 'https://airtable.com/app1/tbl2', external: true })
  assert.equal(resolveActionUrl('mailto:a@b.co', BASE).external, true)
})

test('empty or unsafe values give no link', () => {
  assert.equal(resolveActionUrl('', BASE), null)
  assert.equal(resolveActionUrl('   ', BASE), null)
  assert.equal(resolveActionUrl(null, BASE), null)
  assert.equal(resolveActionUrl(undefined, BASE), null)
  assert.equal(resolveActionUrl('javascript:alert(1)', BASE), null)
  assert.equal(resolveActionUrl('//evil.example/x', BASE), null)
})
