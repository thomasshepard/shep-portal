// Late-rent nudge drafts. Pure: no network, no sending. Thomas approves each
// draft in the portal; nothing here (or anywhere) sends a message. Each draft
// is written as an email (subject + body); the same body works as a text.
import { addDays, fmtUsd } from './rentMath.js'
import { lateFeeCents, lateFeeDate } from './rentLease.js'

export const FRIENDLY_AFTER_DAYS = 3
export const FIRM_AFTER_DAYS = 5

// Invoice statuses that still need a nudge. 'processing' means the tenant has
// started paying (bank payments take days to clear), so nudging stops there.
const UNPAID = new Set(['open', 'past_due', 'failed'])

export function isUnpaid(status) {
  return UNPAID.has(String(status || '').toLowerCase())
}

// Which nudge applies today: 'firm' from day 5 after due, 'friendly' on days 3-4.
export function nudgeStage(dueDate, today) {
  if (!dueDate) return null
  if (today >= addDays(dueDate, FIRM_AFTER_DAYS)) return 'firm'
  if (today >= addDays(dueDate, FRIENDLY_AFTER_DAYS)) return 'friendly'
  return null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function shortDate(d) {
  const [, m, day] = d.split('-').map(Number)
  return `${MONTHS[m - 1]} ${day}`
}

export function firstName(name) {
  return String(name || '').trim().split(/\s+/)[0] || 'there'
}

export function nudgeSubject(stage, address) {
  const where = address ? ` - ${address}` : ''
  return stage === 'firm' ? `Late rent notice${where}` : `Rent reminder${where}`
}

export function composeNudge({ stage, name, address, amountCents, dueDate, payUrl, feeCents, feeDate, today }) {
  const hi = `Hi ${firstName(name)},`
  const link = payUrl ? ` You can pay here: ${payUrl}` : ''
  if (stage === 'friendly') {
    return `${hi} friendly reminder that rent of ${fmtUsd(amountCents)} for ${address} was due ${shortDate(dueDate)}. If it's already on the way, thank you!${link} Let me know if anything is going on. - Thomas`
  }
  let feeLine = ''
  if (feeCents && feeDate) {
    feeLine = feeDate <= today
      ? ` The grace period has ended, so the ${fmtUsd(feeCents)} late fee in your lease now applies.`
      : ` A ${fmtUsd(feeCents)} late fee applies under your lease if it is not received by ${shortDate(feeDate)}.`
  }
  return `${hi} rent of ${fmtUsd(amountCents)} for ${address} was due ${shortDate(dueDate)} and still isn't showing as paid.${feeLine}${link} Please pay today or call me if there is a problem. - Thomas`
}

// existing: [{ lease_invoice_id, stage }] already drafted (any status).
// Returns { drafts, cancelIds }: new drafts to insert, and lease invoice ids
// whose pending drafts should be cancelled because the invoice is no longer unpaid.
export function buildNudgeDrafts({ invoices, leases, units, tenants, properties, existing = [], pending = [], optOuts = [], today }) {
  const leaseMap = new Map(leases.map(r => [r.id, r]))
  const unitMap = new Map(units.map(r => [r.id, r]))
  const tenantMap = new Map(tenants.map(r => [r.id, r]))
  const propMap = new Map(properties.map(r => [r.id, r]))
  // tenant ids with late reminders switched off (e.g. pays by check)
  const off = new Set(optOuts)
  const have = new Set(existing.map(e => `${e.lease_invoice_id}:${e.stage}`))

  const unpaidIds = new Set()
  const drafts = []

  for (const inv of invoices) {
    const f = inv.fields
    if (f.Kind && f.Kind !== 'Rent') continue
    if (!isUnpaid(f.Status)) continue

    const stage = nudgeStage(f['Due Date'], today)
    const tenantEarly = tenantMap.get((f.Tenant || [])[0]) || tenantMap.get((leaseMap.get((f['Lease Agreements'] || [])[0])?.fields['Tenant Management'] || [])[0])
    if (!(tenantEarly && off.has(tenantEarly.id))) unpaidIds.add(inv.id)
    if (!stage) continue
    // Late-arriving firm stage replaces a friendly one that was never drafted.
    if (have.has(`${inv.id}:${stage}`)) continue

    const lease = leaseMap.get((f['Lease Agreements'] || [])[0])
    const unit = lease ? unitMap.get((lease.fields.Property || [])[0]) : null
    const prop = unit ? propMap.get((unit.fields.Property || [])[0]) : null
    const tenant = tenantMap.get((f.Tenant || [])[0]) || tenantMap.get((lease?.fields['Tenant Management'] || [])[0])
    // Reminders off for this tenant: no draft, and any pending one is cancelled.
    if (tenant && off.has(tenant.id)) continue
    unpaidIds.add(inv.id)

    const address = prop?.fields.Address || ''
    const amountCents = Math.round((Number(f['Amount Due']) || 0) * 100)

    const feeCents = unit ? lateFeeCents(amountCents, unit.fields['Late Fee Amount'], unit.fields['Late Fee Cap Percent']) : null
    const grace = unit ? Number(unit.fields['Grace Period Days']) : NaN
    const feeDate = Number.isFinite(grace) ? lateFeeDate(f['Due Date'], grace) : null

    const warnings = []
    if (!tenant?.fields.Email) warnings.push('No email on the tenant record')
    if (stage === 'firm' && !feeCents) warnings.push('No late fee found on the rental unit; the notice does not name one')
    // Phone only matters for the optional manual text.
    const phone = tenant?.fields['Phone number'] || ''
    const textOk = !!phone && tenant?.fields['OK to Text'] === true

    drafts.push({
      lease_invoice_id: inv.id,
      run_key: f['Run Key'] || '',
      stage,
      tenant_name: tenant?.fields.Name || '',
      tenant_id: tenant?.id || '',
      email: tenant?.fields.Email || '',
      subject: nudgeSubject(stage, address),
      phone: textOk ? phone : '',
      address,
      due_date: f['Due Date'],
      amount_cents: amountCents,
      late_fee_cents: stage === 'firm' ? feeCents : null,
      body: composeNudge({ stage, name: tenant?.fields.Name, address, amountCents, dueDate: f['Due Date'], payUrl: f['Stripe Hosted URL'], feeCents, feeDate, today }),
      warnings
    })
  }

  // A pending draft for an invoice that has since been paid (or is paying) is moot.
  const cancelIds = [...new Set(pending.map(p => p.lease_invoice_id).filter(id => !unpaidIds.has(id)))]
  return { drafts, cancelIds }
}
