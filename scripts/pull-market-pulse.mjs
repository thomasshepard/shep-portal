#!/usr/bin/env node
/**
 * Refresh src/data/market.json from FRED (no API key needed, public CSV endpoint).
 *
 *   node scripts/pull-market-pulse.mjs            # fetch everything, rewrite the JSON
 *   node scripts/pull-market-pulse.mjs --check    # fetch + report only, write nothing
 *
 * Replaces only: generated, seller_pressure, price_cut_share, inventory_index, rates, loan_value.
 * Every other key in src/data/market.json is left untouched.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { monthlySeries } from './fred.mjs'

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data', 'market.json')
const CHECK_ONLY = process.argv.includes('--check')

// ── Config ───────────────────────────────────────────────────────────────────
const RATES_START = '2018-01'
const SERIES_START = '2019-01'
const AREAS = [
  { name: 'Putnam County', code: '47141' },
  { name: 'Cumberland County', code: '47035' },
  { name: 'Cookeville metro', code: '18260' },
  { name: 'Tennessee', code: 'TN' },
  { name: 'United States', code: 'US' },
]
const PREFIXES = {
  price: 'MEDLISPRI',
  active: 'ACTLISCOU',
  dom: 'MEDDAYONMAR',
  cut: 'PRIREDCOU',
}

// ── Helpers ──────────────────────────────────────────────────────────────────
const round = (v, d = 4) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d)
const shiftMonth = (ym, delta) => {
  const [y, m] = ym.split('-').map(Number)
  const t = y * 12 + (m - 1) + delta
  return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`
}
const monthlyPayment = (principal, annualRate) => {
  const r = annualRate / 12
  const n = 360
  if (r === 0) return principal / n
  return (principal * r) / (1 - (1 + r) ** -n)
}

async function pool(items, size, fn) {
  const out = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k) }
  }))
  return out
}

// ── Main ─────────────────────────────────────────────────────────────────────
const data = JSON.parse(readFileSync(FILE, 'utf8'))
const before = JSON.stringify({ ...data, generated: null })
const baseYear = data.base_year
const missing = []

// Fetch Realtor.com area series from 2018-01
const jobs = []
for (const a of AREAS) for (const [key, prefix] of Object.entries(PREFIXES)) jobs.push({ area: a.name, key, id: prefix + a.code })
const fetched = await pool(jobs, 8, j => monthlySeries(j.id, RATES_START))
const seriesByArea = new Map(AREAS.map(a => [a.name, { price: new Map(), active: new Map(), dom: new Map(), cut: new Map(), mean2019: null }]))
jobs.forEach((j, i) => {
  if (!fetched[i]) { missing.push(`${j.area} ${j.key} (${j.id})`); return }
  seriesByArea.get(j.area)[j.key] = fetched[i]
})

for (const a of AREAS) {
  const s = seriesByArea.get(a.name)
  const vals = [...s.active.entries()].filter(([ym]) => ym.startsWith(`${baseYear}-`)).map(([, v]) => v)
  s.mean2019 = vals.length ? vals.reduce((sum, v) => sum + v, 0) / vals.length : null
}

// seller_pressure
const sellerPressure = AREAS.map(a => {
  const { price, active, dom, cut, mean2019 } = seriesByArea.get(a.name)
  const month = active.size ? [...active.keys()].sort().at(-1) : null
  const prevMonth = month ? shiftMonth(month, -12) : null
  const priceNow = month != null ? (price.get(month) ?? null) : null
  const pricePrev = prevMonth != null ? (price.get(prevMonth) ?? null) : null
  const activeNow = month != null ? (active.get(month) ?? null) : null
  const domNow = month != null ? (dom.get(month) ?? null) : null
  const domPrev = prevMonth != null ? (dom.get(prevMonth) ?? null) : null
  const cutNow = month != null ? (cut.get(month) ?? null) : null

  return {
    area: a.name,
    month,
    median_list_price: priceNow,
    price_change_yoy: priceNow != null && pricePrev != null && pricePrev !== 0 ? priceNow / pricePrev - 1 : null,
    active_listings: activeNow,
    active_vs_2019: activeNow != null && mean2019 != null && mean2019 !== 0 ? activeNow / mean2019 - 1 : null,
    median_days_on_market: domNow,
    dom_change_yoy: domNow != null && domPrev != null ? domNow - domPrev : null,
    price_cut_share: cutNow != null && activeNow != null && activeNow !== 0 ? cutNow / activeNow : null,
  }
})

// price_cut_share (keep existing area keys)
const priceCutShare = {}
for (const name of Object.keys(data.price_cut_share)) {
  const s = seriesByArea.get(name)
  const pairs = []
  if (s) {
    for (const ym of [...s.active.keys()].filter(m => m >= SERIES_START).sort()) {
      const activeVal = s.active.get(ym)
      const cutVal = s.cut.get(ym)
      if (cutVal != null && activeVal != null && activeVal !== 0) pairs.push([ym, round(cutVal / activeVal, 4)])
    }
  }
  priceCutShare[name] = pairs
}

// inventory_index (all 5 areas)
const inventoryIndex = {}
for (const a of AREAS) {
  const { active, mean2019 } = seriesByArea.get(a.name)
  const pairs = []
  if (mean2019 != null && mean2019 !== 0) {
    for (const ym of [...active.keys()].filter(m => m >= SERIES_START).sort()) {
      pairs.push([ym, round(active.get(ym) / mean2019 * 100, 1)])
    }
  }
  inventoryIndex[a.name] = pairs
}

// rates (stop at newest GS10 month)
const [mortgage, gs10] = await Promise.all([
  monthlySeries('MORTGAGE30US', RATES_START),
  monthlySeries('GS10', RATES_START),
])
if (!mortgage) missing.push('rates mortgage_30yr (MORTGAGE30US)')
if (!gs10) missing.push('rates treasury_10yr (GS10)')

const lastRateMonth = gs10 ? [...gs10.keys()].sort().at(-1) : null
const toPairs = (map, startYm, endYm, dp) =>
  map && endYm
    ? [...map.keys()].filter(ym => ym >= startYm && ym <= endYm).sort().map(ym => [ym, round(map.get(ym), dp)])
    : []
const rates = {
  mortgage_30yr: toPairs(mortgage, RATES_START, lastRateMonth, 2),
  treasury_10yr: toPairs(gs10, RATES_START, lastRateMonth, 2),
}

// loan_value
const todayRate = rates.mortgage_30yr.length ? round(rates.mortgage_30yr.at(-1)[1] / 100, 4) : null
const loanValue = todayRate == null ? [] : (() => {
  const todayPmt = monthlyPayment(data.loan_amount, todayRate)
  return [
    { label: '3%', rate: 0.03 },
    { label: '4%', rate: 0.04 },
    { label: '5%', rate: 0.05 },
    { label: 'Today', rate: todayRate },
  ].map(({ label, rate }) => {
    const pmt = monthlyPayment(data.loan_amount, rate)
    return {
      label,
      rate,
      payment: round(pmt, 2),
      savings_vs_today: round(todayPmt - pmt, 2),
    }
  })
})()

// Validate against existing months before writing
const oldMonths = new Map((data.seller_pressure || []).map(r => [r.area, r.month]))
const errors = []
for (const row of sellerPressure) {
  if (!row.month) errors.push(`${row.area}: no ACTLISCOU month found`)
  const prev = oldMonths.get(row.area)
  if (row.month && prev && row.month < prev) {
    errors.push(`${row.area}: new month ${row.month} is older than existing ${prev}`)
  }
}
if (!lastRateMonth || !rates.mortgage_30yr.length) errors.push('rates: missing GS10 or MORTGAGE30US data')

// Report
for (const row of sellerPressure) console.log(`${row.area}: ${row.month ?? 'none'}`)
console.log(`rates:   ${rates.mortgage_30yr.length} months, ${rates.mortgage_30yr[0]?.[0] ?? 'none'} to ${lastRateMonth ?? 'none'}`)
console.log(`US row:  ${JSON.stringify(sellerPressure.find(r => r.area === 'United States'))}`)
console.log(missing.length ? `Series FRED does not publish (left null):\n  ${missing.join('\n  ')}` : 'All series found.')

if (errors.length) {
  console.error(`Refusing to write:\n  ${errors.join('\n  ')}`)
  process.exit(1)
}

data.seller_pressure = sellerPressure
data.price_cut_share = priceCutShare
data.inventory_index = inventoryIndex
data.loan_value = loanValue
data.rates = rates

const changed = JSON.stringify({ ...data, generated: null }) !== before
if (changed) data.generated = new Date().toISOString().slice(0, 10)

if (CHECK_ONLY) {
  console.log(`--check: ${changed ? 'changes detected, ' : 'no changes, '}nothing written.`)
} else if (!changed) {
  console.log('No data changes; nothing written.')
} else {
  writeFileSync(FILE, JSON.stringify(data))
  console.log(`Wrote ${FILE}`)
}
