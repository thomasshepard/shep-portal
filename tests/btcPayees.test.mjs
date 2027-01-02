// Step 4 of the Bitcoin page: who gets paid. The mistake to prevent is copying one
// person's address while the other's name is showing.
// Made-up addresses only (repeated characters, not real wallets): this repo is public.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  PAYEES, PAYEE_KEYS, DEFAULT_PAYEE, ADDRESS_TABLE, looksLikeBitcoinAddress, payeeAddress, payeeByType, payeeView,
  newTransfer, transferToForm, editedTransfer, transferFeed, transferStats,
} from '../src/lib/btcPayees.js'

const ANGEL = 'bc1q' + 'a'.repeat(38)
const JANINE = '1' + 'J'.repeat(33)
const builtIn = { janine: JANINE }
const row = (Person, Address) => ({ id: 'rec', fields: { Person, Address } })
const savedOk = { data: [row('Angel', ANGEL)], error: null }
const other = (k) => PAYEE_KEYS.find((x) => x !== k)

test('Angel is picked when the page opens', () => {
  assert.equal(DEFAULT_PAYEE, 'angel')
  assert.deepEqual(PAYEE_KEYS, ['angel', 'janine'])
})

// Every state the address table can be in, for each person.
const STATES = {
  loading: null,
  saved: savedOk,
  'both saved': { data: [row('Janine', JANINE), row('Angel', ANGEL)], error: null },
  empty: { data: [], error: null },
  'no table yet': { data: null, error: 'Invalid permissions, or the requested model was not found.' },
  'read failed': { data: null, error: 'HTTP 500' },
  "Janine's address in Angel's row": { data: [row('Angel', JANINE)], error: null },
  'only a Janine row': { data: [row('Janine', ANGEL)], error: null },
}

test('the name and the address on screen always belong to the same person', () => {
  const owner = { [ANGEL]: 'angel', [JANINE]: 'janine' }
  for (const [state, saved] of Object.entries(STATES)) {
    for (const key of PAYEE_KEYS) {
      for (const lastCopied of [null, ...PAYEE_KEYS]) {
        const v = payeeView(key, { builtIn, saved, lastCopied })
        const where = `${key}, ${state}, last copied ${lastCopied}`
        if (v.address) assert.equal(owner[v.address], key, where)
        assert.equal(v.canCopy, !!v.address, where)
        assert.equal(!!v.message, !v.address, where)
        for (const label of ['name', 'title', 'subtitle', 'walletLabel', 'copyLabel', 'copiedLabel', 'saveLabel', 'savedToast']) {
          assert.ok(v[label].includes(PAYEES[key].name), `${where}: ${label}`)
          assert.ok(!v[label].includes(PAYEES[other(key)].name), `${where}: ${label}`)
        }
      }
    }
  }
})

test('switching back and forth gives each person their own address every time', () => {
  for (const key of ['angel', 'janine', 'angel', 'angel', 'janine']) {
    assert.equal(payeeView(key, { builtIn, saved: savedOk }).address, key === 'angel' ? ANGEL : JANINE)
  }
})

test('with nothing saved for Angel, the page says so and there is nothing to copy', () => {
  const blank = { data: [row('Angel', '  '), row('', ANGEL), { id: 'x', fields: {} }], error: null }
  for (const saved of [STATES.empty, STATES['no table yet'], STATES['only a Janine row'], blank]) {
    const v = payeeView('angel', { builtIn, saved })
    assert.equal(v.message, 'No address saved for Angel')
    assert.equal(v.canCopy, false)
    assert.equal(v.address, '')
  }
})

test('a failed read or a slow load is not reported as "no address saved"', () => {
  assert.match(payeeAddress('angel', builtIn, STATES['read failed']).message, /Couldn't read Angel's address/)
  assert.match(payeeAddress('angel', builtIn, null).message, /Loading Angel's address/)
})

test('a doubtful address is never offered for copying', () => {
  const two = { data: [row('Angel', ANGEL), row('angel ', 'bc1q' + 'c'.repeat(38))], error: null }
  assert.match(payeeAddress('angel', builtIn, two).message, /more than one/)
  assert.match(payeeAddress('angel', builtIn, STATES["Janine's address in Angel's row"]).message, /is Janine's/)
  for (const bad of [ANGEL.slice(0, -1), ANGEL + 'a', 'bitcoin:' + ANGEL, ANGEL.slice(0, 20) + ' ' + ANGEL.slice(20), 'ask Angel', '0x' + 'a'.repeat(40)]) {
    const a = payeeAddress('angel', builtIn, { data: [row('Angel', bad)], error: null })
    assert.equal(a.address, '', bad)
    assert.match(a.message, /doesn't look like/, bad)
  }
  // The same address twice, or stray spaces around it, is fine.
  const twice = { data: [row('Angel', ` ${ANGEL}\n`), row(' ANGEL', ANGEL)], error: null }
  assert.equal(payeeAddress('angel', builtIn, twice).address, ANGEL)
})

test('address shapes', () => {
  for (const ok of ['bc1q' + 'a'.repeat(38), 'bc1q' + 'a'.repeat(58), 'bc1p' + 'a'.repeat(58), '3' + 'A'.repeat(33), '1' + 'A'.repeat(25)]) {
    assert.ok(looksLikeBitcoinAddress(ok), ok)
  }
  for (const bad of ['', 'bc1p' + 'a'.repeat(38), 'bc1q' + 'b'.repeat(38), '1' + 'O'.repeat(33), '1' + 'A'.repeat(20)]) {
    assert.ok(!looksLikeBitcoinAddress(bad), bad)
  }
})

test('after switching, it warns that the other address is still the one copied', () => {
  const warn = (key, lastCopied) => payeeView(key, { builtIn, saved: savedOk, lastCopied }).clipboardWarning
  assert.equal(warn('angel', 'janine'), "The last address you copied here was Janine's, not Angel's.")
  assert.equal(warn('janine', 'angel'), "The last address you copied here was Angel's, not Janine's.")
  assert.equal(warn('angel', 'angel'), '')
  assert.equal(warn('angel', null), '')
})

const form = { date: '2030-01-04', btc: '0.0018', price: '50000', feeSats: '300', feeUSD: '', convRate: '', note: 'Week 1' }

test("a new payment goes to the picked person's own table and fields", () => {
  const a = newTransfer('angel', form)
  assert.equal(a.tableId, 'tbluM8P9tWryBX6j0')
  assert.deepEqual(a.fields, {
    fldSQiIxsV4eQkyLA: '2030-01-04', fld4zepe4IUDVJ1MX: 0.0018, fldA4GL2xtlnAU2Cq: 50000,
    fld2lVMPRcKuOiqyP: 300, fldrhYR2fX5tYur2y: 'Week 1',
  })
  const j = newTransfer('janine', form)
  assert.equal(j.tableId, 'tblz9xROlto0R2xCz')
  assert.deepEqual(j.fields, {
    fldezoIxNO07cStc6: '2030-01-04', fldgucypKQpoieHU2: 0.0018, fld4Ql8993mh046pG: 50000, fldzNLiszLvOJMUlR: 300,
  })
})

test('the two people share no table or field, and no formula field is written', () => {
  const a = Object.values(PAYEES.angel.fields)
  const j = Object.values(PAYEES.janine.fields)
  assert.equal(new Set([...a, ...j]).size, a.length + j.length)
  assert.notEqual(PAYEES.angel.tableId, PAYEES.janine.tableId)
  const formulas = ['fldDKiViA8MQLvhXS', 'fldF6w9e6NlODCGDX', 'fldg9GWPAwJEJ82nr', 'fldkirkFUCJZpQZGr']
  assert.ok(![...a, ...j].some((id) => formulas.includes(id)))
})

test('pesos are saved when a conversion rate is given', () => {
  const { fields } = newTransfer('angel', { ...form, btc: '0.002', convRate: '58', feeUSD: '0.15' })
  assert.equal(fields.fld9ud39HeLKVk3lo, 58)
  assert.equal(fields.fld2I52I901Pl6JcQ, 5800)
  assert.equal(fields.fldvqT5vrHvExT3tE, 0.15)
})

// Airtable leaves an empty field out of the record entirely.
const noPrice = { id: 'rec1', fields: { Date: '2029-12-10', BTC: 0.0002, Fee: 400, 'Amount (USD)': 0, Note: 'Test' } }

test('a payment with no BTC price shows, adds up, and keeps its blank price when edited', () => {
  const [item] = transferFeed({ angel: [noPrice] })
  assert.equal(item.label, 'LC → Angel')
  assert.equal(item.btc, 0.0002)
  const edit = transferToForm(noPrice)
  assert.equal(edit.price, '')
  const { tableId, fields } = editedTransfer('angel', { ...edit, note: 'Test payment' })
  assert.equal(tableId, PAYEES.angel.tableId)
  assert.equal(fields.fldA4GL2xtlnAU2Cq, null)
  assert.equal(fields.fld2lVMPRcKuOiqyP, 400)
  assert.equal(fields.fldrhYR2fX5tYur2y, 'Test payment')
})

test('history shows both people, each row labelled and tied to its own table', () => {
  const angel = [{ id: 'a1', fields: { Date: '2030-01-04', BTC: 0.002 } }, noPrice]
  const janine = Array.from({ length: 12 }, (_, i) => ({ id: `j${i}`, fields: { Date: `2029-12-${20 - i}`, BTC: 0.001 } }))
  const feed = transferFeed({ angel, janine })
  assert.deepEqual(feed.filter((x) => x.label === 'LC → Angel').map((x) => x.id), ['a1', 'rec1'])
  assert.equal(feed.filter((x) => x.label === 'LC → Janine').length, 10)
  for (const item of feed) assert.equal(`LC → ${payeeByType(item.type).name}`, item.label)
  assert.equal(payeeByType('rh'), null)

  const stats = transferStats({ angel, janine })
  assert.deepEqual(stats.people.map((p) => [p.name, p.count]), [['Angel', 2], ['Janine', 12]])
  assert.ok(Math.abs(stats.total - 0.0142) < 1e-12)
  assert.deepEqual(stats.last, { name: 'Angel', date: '2030-01-04', btc: 0.002 })
  assert.equal(transferStats({}).last, null)
})

// ── The page itself ──────────────────────────────────────────────────────────

const page = fs.readFileSync('src/pages/Bitcoin.jsx', 'utf8')

test('the page has one copy route, and it takes name and address from the same place', () => {
  assert.equal(page.match(/clipboard\.writeText\(/g).length, 1)
  assert.match(page, /clipboard\.writeText\(address\)/)
  assert.equal(page.match(/copyAddress\(view\)/g).length, 1)
  assert.ok(page.includes('fetchAllRecords(ADDRESS_TABLE'))
  assert.equal(ADDRESS_TABLE, 'Pay Addresses')
})

test('no wallet address in the source besides the one line that was already there', () => {
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(path.join(dir, e.name)) : /\.(jsx?|ts|sql|md)$/.test(e.name) ? [path.join(dir, e.name)] : [])
  const hits = ['src', 'supabase', 'docs'].flatMap(files).flatMap((f) =>
    fs.readFileSync(f, 'utf8').split('\n')
      .filter((line) => (line.match(/[A-Za-z0-9]+/g) || []).some((w) => /[a-z]/.test(w) && /\d/.test(w.slice(1)) && looksLikeBitcoinAddress(w)))
      .map((line) => `${f}: ${line.split('=')[0].trim()}`))
  assert.deepEqual(hits, [`${path.join('src', 'pages', 'Bitcoin.jsx')}: const JANINE_ADDRESS`])
})
