// Late rent reminder drafts. Pure: no network, and nothing here sends anything.
// Thomas approves each draft in the portal and sends it from his own mail app.
import { addDays, fmtUsd, toCents } from './rentMath.js'
import { graceThrough, lateFeeCents, lateFeeDate, unitLateTerms } from './rentLease.js'

export const FRIENDLY_AFTER_DAYS = 3
export const FIRM_AFTER_DAYS = 5

const arr = v => (Array.isArray(v) ? v : [])

// 'processing' is left out: a bank payment takes days to clear, so reminders
// stop once one has started. They come back if it fails.
const UNPAID = new Set(['open', 'failed', 'past due', 'past_due'])
export const isUnpaid = status => UNPAID.has(String(status || '').trim().toLowerCase())

// 'firm' from day 5 after the due date, 'friendly' on days 3 and 4.
export function nudgeStage(dueDate, today) {
  if (!dueDate) return null
  if (today >= addDays(dueDate, FIRM_AFTER_DAYS)) return 'firm'
  if (today >= addDays(dueDate, FRIENDLY_AFTER_DAYS)) return 'friendly'
  return null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const shortDate = d => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`
const firstName = name => String(name || '').trim().split(/\s+/)[0] || 'there'

// unpaidCents is less than amountCents when part of the rent has come in.
// fee: { cents, lastDay, from } or null. lastDay is the last on-time day.
export function composeNudge({ stage, name, address, amountCents, unpaidCents, dueDate, payUrl, fee, today }) {
  const part = unpaidCents < amountCents
  const rent = `rent of ${fmtUsd(amountCents)}${address ? ` for ${address}` : ''} was due ${shortDate(dueDate)}`
  const link = payUrl ? ` You can pay here: ${payUrl}` : ''
  if (stage === 'friendly') {
    const left = part ? ` ${fmtUsd(unpaidCents)} of it is still open.` : ''
    return `Hi ${firstName(name)}, friendly reminder that ${rent}.${left} If it's already on the way, thank you!${link} Let me know if anything is going on. - Thomas`
  }
  const left = part ? ` and ${fmtUsd(unpaidCents)} of it still isn't showing as paid.` : ` and still isn't showing as paid.`
  let feeLine = ''
  if (fee) {
    feeLine = fee.from <= today
      ? ` The grace period has ended, so the ${fmtUsd(fee.cents)} late fee in your lease now applies.`
      : ` A ${fmtUsd(fee.cents)} late fee applies under your lease if it is not received by ${shortDate(fee.lastDay)}.`
  }
  return `Hi ${firstName(name)}, ${rent}${left}${feeLine}${link} Please pay today or call me if there is a problem. - Thomas`
}

// The fee to name in the firm notice. Same terms the late fee drafts use, so
// the two never quote different amounts. Anything missing means no fee named.
function feeTerms(unit, scheduleRow, unpaidCents, dueDate) {
  const { grace, flatFee, capPct } = unitLateTerms(unit, scheduleRow)
  if (!(Number.isInteger(grace) && grace >= 1) || !(flatFee > 0) || !(capPct > 0 && capPct <= 100)) return null
  return {
    cents: lateFeeCents(unpaidCents, flatFee, capPct),
    lastDay: graceThrough(dueDate, grace),
    from: lateFeeDate(dueDate, grace),
  }
}

// Every rent invoice the portal sent, by Run Key. Two rows can share a key (two
// tabs sending at once) and only one gets Stripe's updates, so they are read
// together. Rows with no Run Key are older hand-made invoices whose status
// nothing keeps up to date: no reminders for those.
function rentByKey(invoices) {
  const rent = invoices.filter(r => r.fields['Run Key'] && r.fields.Kind === 'Rent')
  const voided = new Set(rent.filter(r => r.fields.Status === 'void').map(r => r.fields['Stripe Invoice ID']).filter(Boolean))
  const out = new Map()
  for (const r of rent) {
    const f = r.fields
    // A draft row was never sent. If its twin was, the twin says how it stands.
    if (f.Status === 'void' || f.Status === 'draft' || voided.has(f['Stripe Invoice ID'])) continue
    if (!out.has(f['Run Key'])) out.set(f['Run Key'], [])
    out.get(f['Run Key']).push(r)
  }
  return out
}

// The reminder that should be waiting today for one rent invoice, or null.
function wanted(runKey, rows, ix, off, today) {
  if (!rows.every(r => isUnpaid(r.fields.Status))) return null
  const row = rows.find(r => r.fields['Stripe Hosted URL']) || rows[0]
  const f = row.fields
  const stage = nudgeStage(f['Due Date'], today)
  const amountCents = toCents(f['Amount Due'] ?? 0)
  const unpaidCents = Math.min(...rows.map(r => toCents(r.fields['Amount Due'] ?? 0) - toCents(r.fields['Amount Paid'] ?? 0)))
  if (!stage || unpaidCents <= 0) return null

  const lease = ix.leases.get(arr(f['Lease Agreements'])[0])
  const tenant = ix.tenants.get(arr(f.Tenant)[0]) || ix.tenants.get(arr(lease?.fields['Tenant Management'])[0])
  if (tenant && off.has(tenant.id)) return null
  const unit = ix.units.get(arr(lease?.fields.Property)[0])
  const property = ix.properties.get(arr(f.Property)[0]) || ix.properties.get(arr(unit?.fields.Property)[0])
  const address = property?.fields.Address || ''
  const name = tenant?.fields.Name || ''
  const email = tenant?.fields.Email || ''
  const phone = tenant?.fields['OK to Text'] === true ? tenant.fields['Phone number'] || '' : ''
  const fee = stage === 'firm' ? feeTerms(unit, ix.schedule.get(arr(f['Rent Schedule'])[0]), unpaidCents, f['Due Date']) : null

  const warnings = []
  if (!email) warnings.push('No email on the tenant record')
  if (lease?.fields.Status === 'Closed') warnings.push('This lease is closed')
  if (stage === 'firm' && !fee) warnings.push('Grace days, late fee or cap is missing on the rental unit, so this names no late fee')

  return {
    run_key: runKey,
    stage,
    lease_invoice_id: row.id,
    tenant_id: tenant?.id || '',
    tenant_name: name,
    email,
    phone,
    address,
    due_date: f['Due Date'],
    unpaid_cents: unpaidCents,
    subject: `${stage === 'firm' ? 'Late rent notice' : 'Rent reminder'}${address ? ` - ${address}` : ''}`,
    body: composeNudge({ stage, name, address, amountCents, unpaidCents, dueDate: f['Due Date'], payUrl: f['Stripe Hosted URL'], fee, today }),
    warnings,
  }
}

const CHANGED = 'The amount, late fee or contact details changed after you opened this email. Check it before you send'

// Compares what should be waiting with the saved reminders.
//   create  new drafts
//   update  [{ id, from, patch }] changes to saved ones, only if still at status `from`
//
// One reminder per Run Key and stage, ever. Statuses:
//   pending    waiting for approval. Follows the invoice: amount, late fee, email.
//   approved   he said yes, not marked sent yet. Goes back to pending if the
//              text or the address changes, unless he already opened the email.
//   sent, skipped   his decision. Never comes back.
//   cancelled  dropped before approval (paid, paying, switched off). Comes back
//              if the rent turns out unpaid after all, like a bank payment that fails.
//   closed     dropped after approval. He may have sent it, so it never comes back.
export function planNudges({ invoices, leases, units, tenants, properties, schedule = [], existing = [], optOuts = [], today }) {
  const map = rows => new Map((rows || []).map(r => [r.id, r]))
  const ix = { leases: map(leases), units: map(units), tenants: map(tenants), properties: map(properties), schedule: map(schedule) }
  const off = new Set(optOuts)
  const want = new Map()
  for (const [key, rows] of rentByKey(invoices)) {
    const w = wanted(key, rows, ix, off, today)
    if (w) want.set(key, w)
  }

  const update = []
  const have = new Set()
  for (const n of existing) {
    have.add(`${n.run_key}|${n.stage}`)
    const w = want.get(n.run_key)
    const current = w && w.stage === n.stage ? w : null
    const back = () => update.push({ id: n.id, from: n.status, patch: { ...current, status: 'pending', edited_body: null, opened_at: null } })
    if (n.status === 'pending' && !current) update.push({ id: n.id, from: 'pending', patch: { status: 'cancelled' } })
    else if (n.status === 'approved' && !current) update.push({ id: n.id, from: 'approved', patch: { status: 'closed' } })
    else if (n.status === 'cancelled' && current) back()
    else if (current && ['pending', 'approved'].includes(n.status) && (n.body !== current.body || n.email !== current.email || n.phone !== current.phone)) {
      // Once he opened the email it may be out. Say what changed, and leave it to him.
      if (!n.opened_at) back()
      else if (!n.warnings?.includes(CHANGED)) update.push({ id: n.id, from: n.status, patch: { warnings: [...(n.warnings || []), CHANGED] } })
    }
  }
  const create = [...want.values()].filter(w => !have.has(`${w.run_key}|${w.stage}`))
  return { create, update }
}
