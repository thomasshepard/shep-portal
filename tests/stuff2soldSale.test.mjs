import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localToday, validateSale, saleDefaults } from '../src/lib/stuff2soldSale.js'

const now = new Date(2027, 0, 15, 23, 30) // Jan 15 2027, late evening local

test('localToday is the local date', () => {
  assert.equal(localToday(now), '2027-01-15')
  assert.equal(localToday(new Date(2027, 8, 5)), '2027-09-05')
})

test('validateSale strips $ , spaces and rounds to cents', () => {
  assert.deepEqual(validateSale({ price: ' $1,234.567 ', date: '2027-01-10' }, now), { ok: true, price: 1234.57, date: '2027-01-10' })
  assert.deepEqual(validateSale({ price: '40', date: '2027-01-15' }, now), { ok: true, price: 40, date: '2027-01-15' })
})

test('validateSale rejects bad prices', () => {
  for (const price of ['', 'abc', '0', '-5', '100000.01', '1e3', '12abc']) {
    assert.equal(validateSale({ price, date: '2027-01-10' }, now).ok, false, price)
  }
  assert.equal(validateSale({ price: '100000', date: '2027-01-10' }, now).ok, true)
})

test('validateSale rejects bad, impossible and future dates', () => {
  for (const date of ['', '1/10/2027', '2027-02-30', '2027-13-01', '2027-01-16']) {
    assert.equal(validateSale({ price: '10', date }, now).ok, false, date)
  }
  assert.equal(validateSale({ price: '10', date: '2027-01-15' }, now).ok, true)
})

test('saleDefaults: saved sale wins, else list price and today', () => {
  assert.deepEqual(saleDefaults({ soldPrice: 55, soldDate: '2027-01-02', listPrice: 60 }, now), { price: '55', date: '2027-01-02' })
  assert.deepEqual(saleDefaults({ listPrice: 60 }, now), { price: '60', date: '2027-01-15' })
  assert.deepEqual(saleDefaults({}, now), { price: '', date: '2027-01-15' })
})
