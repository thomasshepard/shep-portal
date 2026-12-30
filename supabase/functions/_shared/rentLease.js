// Lease-driven rent terms (phase 2, step 1): amount, due day, grace and late-fee
// date are read from the lease and rental unit instead of Rent Schedule rows.
import { addDays, clampDay, rentAccountKey, toCents, fmtUsd, ymd } from './rentMath.js'

const num = v => (v === undefined || v === null || v === '' ? null : Number(v))

// Day of month from a YYYY-MM-DD start date, or null.
export function dueDayFromStartDate(startDate) {
  if (typeof startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(startDate)) return null
  return Number(startDate.slice(8, 10))
}

// Due day: optional lease override, else the start date's day of month.
export function leaseDueDay(lease) {
  const o = num(lease.fields['Due Day Override'])
  if (o !== null) return Number.isInteger(o) && o >= 1 && o <= 31 ? o : null
  return dueDayFromStartDate(lease.fields['Start Date'])
}

// First due date on or after `today` for the lease (day clamped to month length).
export function leaseNextDue(dueDay, today) {
  const [y, m] = today.split('-').map(Number)
  let year = y
  let month = m
  let candidate = ymd(year, month, clampDay(year, month, dueDay))
  if (candidate < today) {
    month += 1
    if (month > 12) { month = 1; year += 1 }
    candidate = ymd(year, month, clampDay(year, month, dueDay))
  }
  return candidate
}

// Rent lines from the lease: Rent, Pet rent, Other fees (zero lines dropped).
export function leaseLines(lease) {
  const f = lease.fields
  const parts = [
    { name: 'Rent', cents: toCents(f['Rent Amount']) },
    { name: 'Pet rent', cents: toCents(f['Pet Rent']) },
    { name: 'Other fees', cents: toCents(f['Other Fees to Tenant']) }
  ]
  return parts.filter(p => p.cents > 0)
}

// Last on-time day. The due date is grace day 1, so 5 grace days end on due+4.
// The lease moves a last day that lands on a Sunday to Monday (spec section 3b).
export function graceThrough(dueDate, graceDays) {
  const last = addDays(dueDate, graceDays - 1)
  return new Date(last + 'T12:00:00Z').getUTCDay() === 0 ? addDays(last, 1) : last
}

// First day the rent is late: the day after the last on-time day.
export function lateFeeDate(dueDate, graceDays) {
  return addDays(graceThrough(dueDate, graceDays), 1)
}

// Late fee terms from the rental unit, with the billing row's override on top.
// Late Fee Cap Percent is an Airtable percent field, which the API returns as a
// fraction (10% arrives as 0.1). capPct is in percent (10).
export function unitLateTerms(unit, scheduleRow) {
  const cap = num(unit?.fields['Late Fee Cap Percent'])
  return {
    grace: num(unit?.fields['Grace Period Days']),
    flatFee: num(scheduleRow?.fields['Late Fee Override']) ?? num(unit?.fields['Late Fee Amount']),
    capPct: cap === null ? null : Math.round(cap * 10000) / 100,
  }
}

// Late fee: smaller of the flat fee and cap percent of rent (cents), or null.
export function lateFeeCents(rentCents, flatFee, capPercent) {
  const flat = num(flatFee)
  if (flat === null) return null
  const flatC = toCents(flat)
  const cap = num(capPercent)
  if (cap === null) return flatC
  return Math.min(flatC, Math.round(rentCents * cap / 100))
}

// Everything the readiness table and the preview need for one lease.
export function leaseTerms({ lease, unit, property, payer, today }) {
  const f = lease.fields
  const lines = leaseLines(lease)
  const cents = lines.reduce((s, l) => s + l.cents, 0)
  const dueDay = leaseDueDay(lease)
  const accountName = property?.fields['Stripe Account'] || ''
  const account = rentAccountKey(accountName)
  const { grace, flatFee, capPct } = unitLateTerms(unit)
  const email = payer?.fields.Email || ''
  const endDate = f['End Date'] || null

  const checks = {
    stripeAccount: account
      ? { ok: true, detail: accountName }
      : { ok: false, detail: accountName ? `"${accountName}" is not set up for rent` : 'No Stripe account on the property' },
    payer: !payer
      ? { ok: false, detail: 'Lease has no tenant record' }
      : !email
        ? { ok: false, detail: 'Payer has no email' }
        : { ok: true, detail: `${payer.fields.Name || ''} <${email}>` },
    rent: cents > 0
      ? { ok: true, detail: lines.map(l => `${l.name} ${fmtUsd(l.cents)}`).join(' + ') }
      : { ok: false, detail: 'Rent Amount is empty or $0 on the lease' },
    dueDay: dueDay
      ? { ok: true, detail: f['Due Day Override'] ? `Day ${dueDay} (override)` : `Day ${dueDay} (from start date)` }
      : { ok: false, detail: 'No Start Date on the lease and no Due Day Override' },
    graceLateFee: grace !== null && flatFee !== null
      ? { ok: true, detail: `${grace} days grace, ${fmtUsd(toCents(flatFee))} late fee${capPct !== null ? `, capped at ${capPct}%` : ', no cap set, so no late fee will be drafted'}` }
      : { ok: false, detail: 'Grace period or late fee is not set on the rental unit' }
  }

  const problems = Object.values(checks).filter(c => !c.ok).map(c => c.detail)
  if (endDate && endDate < today) {
    problems.push(`Lease ended ${endDate}; update End Date or Status if it is month to month`)
  }

  return {
    lines, cents, dueDay, account, accountName, grace, flatFee, capPct, endDate, checks, problems,
    ready: Object.values(checks).every(c => c.ok)
  }
}
