// Late rent (phase 2): marks unpaid rent invoices Past Due after the unit's
// grace period and drafts one late fee per rent invoice. A draft is only an
// Airtable row. Nothing reaches Stripe or a tenant until an admin taps Send.
// Pure apart from `deps`, so the tests run it with no keys and no network.
import { addDays, centralToday, dueDateUnixNoonCentral, fmtUsd, fromCents, rentAccountKey, toCents } from './rentMath.js'
import { graceThrough, lateFeeCents, lateFeeDate, unitLateTerms } from './rentLease.js'
import { LI, LEASE_INVOICE_TABLE } from './rentSend.js'
import { LI_EXTRA } from './rentWebhook.js'

export const LATE_FEE_PREFIX = 'late-fee:'
// Stripe needs a due date on an emailed invoice. The spec doesn't name one for fees.
export const LATE_FEE_DUE_DAYS = 7

// One key per rent Run Key, so a rent invoice can only ever have one fee.
export const lateFeeRunKey = rentKey => LATE_FEE_PREFIX + rentKey

const UNPAID = new Set(['open', 'failed', 'Past Due'])
const RUN_KEY = /^late-fee:[A-Za-z0-9]+:\d{4}-\d{2}-\d{2}$/
const byId = (a, b) => String(a.id).localeCompare(String(b.id))
const first = v => (Array.isArray(v) ? v[0] : undefined)

// Rows that were really sent: not void, and not a draft that never reached Stripe.
const isSentRent = r => r.fields.Kind === 'Rent' && r.fields['Run Key'] && r.fields.Status !== 'void' &&
  !(r.fields.Status === 'draft' && !r.fields['Stripe Invoice ID'])

function groupByKey(rows) {
  const out = new Map()
  for (const r of [...rows].sort(byId)) {
    const k = r.fields['Run Key']
    if (!out.has(k)) out.set(k, [])
    out.get(k).push(r)
  }
  return out
}

function indexData(data) {
  const map = rows => new Map((rows || []).map(r => [r.id, r]))
  return {
    leases: map(data.leases), units: map(data.units), tenants: map(data.tenants),
    properties: map(data.properties), schedule: map(data.schedule),
    rent: groupByKey(data.invoices.filter(isSentRent)),
    fees: groupByKey(data.invoices.filter(r => r.fields.Kind === 'Late fee' && r.fields['Run Key'])),
  }
}

const paidCents = r => toCents(r.fields['Amount Paid'] ?? 0)
const isCovered = r => toCents(r.fields['Amount Due']) > 0 && paidCents(r) >= toCents(r.fields['Amount Due'])

// The same Run Key can sit on two rows (two tabs sending at once), and only one
// of them gets Stripe's updates. So one paid or processing row settles them all.
function rentState(rows) {
  if (!rows?.length) return 'void'
  const has = s => rows.some(r => r.fields.Status === s)
  if (has('paid') || rows.some(isCovered)) return 'paid'
  if (has('processing')) return 'processing'
  const other = rows.find(r => !UNPAID.has(r.fields.Status))
  return other ? String(other.fields.Status || 'blank') : 'unpaid'
}

// Everything known about one rent invoice today: is it late, and what is the fee?
// `problems` are plain messages. Any problem means no fee, never a guess.
function assess(rows, ix, today) {
  const rent = rows[0]
  const f = rent.fields
  const lease = ix.leases.get(first(f['Lease Agreements']))
  const unit = ix.units.get(first(lease?.fields.Property))
  const property = ix.properties.get(first(f.Property)) || ix.properties.get(first(unit?.fields.Property))
  const tenant = ix.tenants.get(first(f.Tenant))
  const terms = unitLateTerms(unit, ix.schedule.get(first(f['Rent Schedule'])))
  const dueDate = f['Due Date'] || null
  const graceOk = Number.isInteger(terms.grace) && terms.grace >= 1
  const unpaidCents = Math.max(0, Math.min(...rows.map(r => toCents(r.fields['Amount Due']) - paidCents(r))))

  const problems = []
  if (!graceOk) problems.push('Grace Period Days is not set on the rental unit')
  if (!(terms.flatFee > 0)) problems.push('Late Fee Amount is not set on the rental unit')
  if (!(terms.capPct > 0 && terms.capPct <= 100)) problems.push('Late Fee Cap Percent is not set on the rental unit, or is over 100%')
  if (lease?.fields['Billing On'] !== true) problems.push('Billing On is off for this lease')
  if (lease?.fields.Status === 'Closed') problems.push('The lease is closed')
  if (!tenant) problems.push('The rent invoice has no tenant')
  if (!rentAccountKey(f['Stripe Account'])) problems.push('The rent invoice has no Stripe account that is set up for rent')
  if (!f['Stripe Invoice ID']) problems.push('The rent invoice has no Stripe invoice to check')
  if (!isLateFeeRunKey(lateFeeRunKey(f['Run Key']))) problems.push('The rent invoice has an unusual Run Key')
  if (!unpaidCents) problems.push('The rent invoice has no amount due')

  const lateFrom = graceOk && dueDate ? lateFeeDate(dueDate, terms.grace) : null
  return {
    rent, terms, dueDate, graceOk, unpaidCents, problems, lateFrom,
    state: rentState(rows),
    graceEnd: lateFrom ? graceThrough(dueDate, terms.grace) : null,
    isLate: !!lateFrom && today >= lateFrom,
    feeCents: problems.length ? 0 : lateFeeCents(unpaidCents, terms.flatFee, terms.capPct),
    address: property?.fields.Address || '',
    payerName: tenant?.fields.Name || '',
    accountName: f['Stripe Account'] || '',
  }
}

// What the daily check would do today. Changes nothing.
export function planLateRent(data, today) {
  const ix = indexData(data)
  const items = []
  const notes = []
  for (const [rentKey, rows] of ix.rent) {
    const a = assess(rows, ix, today)
    // Paid in full but still Past Due: the payment landed just as the check wrote.
    const paidIds = rows.filter(r => r.fields.Status === 'Past Due' && isCovered(r)).map(r => r.id)
    if (paidIds.length) items.push({ rentKey, markIds: [], draft: false, paidIds })
    if (a.state !== 'unpaid' || !a.dueDate || today <= a.dueDate) continue
    const note = text => notes.push({ rentKey, address: a.address, payerName: a.payerName, dueDate: a.dueDate, text })
    if (!a.graceOk) {
      note('Rent is unpaid, but it was not marked Past Due and no late fee was drafted: ' + a.problems.join('; '))
      continue
    }
    if (!a.isLate) continue
    const markIds = rows.filter(r => r.fields.Status !== 'Past Due').map(r => r.id)
    const hasFee = ix.fees.has(lateFeeRunKey(rentKey))
    if (!hasFee && a.problems.length) note('No late fee was drafted: ' + a.problems.join('; '))
    const draft = !hasFee && !a.problems.length && a.feeCents > 0
    if (markIds.length || draft) items.push({ rentKey, markIds, draft, paidIds: [] })
  }
  return { items, notes }
}

export async function runDailyLateRent({ data, today, deps }) {
  const { items, notes } = planLateRent(data, today)
  const result = { today, markedPastDue: 0, feesDrafted: 0, notes, errors: [] }
  for (const { rentKey } of items) {
    try {
      // Read these rows again right before writing: a payment may have landed
      // since the full read, and a paying tenant must never be marked Past Due.
      const feeKey = lateFeeRunKey(rentKey)
      const fresh = [...await deps.invoicesByRunKey(rentKey), ...await deps.invoicesByRunKey(feeKey)]
      const now = planLateRent({ ...data, invoices: fresh }, today).items[0]
      if (!now) continue
      for (const id of now.paidIds) {
        await deps.updateRecord(LEASE_INVOICE_TABLE, id, { [LI.status]: 'paid' })
      }
      for (const id of now.markIds) {
        await deps.updateRecord(LEASE_INVOICE_TABLE, id, { [LI.status]: 'Past Due' })
        result.markedPastDue++
      }
      if (!now.draft) continue
      const ix = indexData({ ...data, invoices: fresh })
      const { rent, feeCents, accountName } = assess(ix.rent.get(rentKey), ix, today)
      const f = rent.fields
      await deps.createRecord(LEASE_INVOICE_TABLE, {
        [LI.status]: 'draft',
        [LI.runKey]: feeKey,
        [LI.kind]: 'Late fee',
        [LI.amountDue]: fromCents(feeCents),
        ...(first(f['Rent Schedule']) ? { [LI.rentSchedule]: [first(f['Rent Schedule'])] } : {}),
        [LI.leaseAgreements]: [first(f['Lease Agreements'])],
        [LI.tenant]: [first(f.Tenant)],
        ...(first(f.Property) ? { [LI.property]: [first(f.Property)] } : {}),
        [LI.stripeAccount]: accountName,
      })
      result.feesDrafted++
    } catch (e) {
      result.errors.push({ rentKey, error: String(e.message || e) })
    }
  }
  return result
}

function blockedReason(a, rows) {
  if (!a || a.state === 'void') return 'The rent invoice was voided, so this fee cannot be sent. Skip it.'
  if (a.state === 'paid') {
    const on = rows.map(r => r.fields['Paid Date']).find(Boolean)
    return `The rent was paid${on ? ` on ${String(on).slice(0, 10)}` : ''}, so this fee cannot be sent. Skip it.`
  }
  if (a.state === 'processing') return 'A bank payment for this rent is clearing. Send stays off until it clears or fails.'
  if (a.state !== 'unpaid') return `The rent invoice is now ${a.state}, so this fee cannot be sent.`
  if (a.problems.length) return a.problems.join('; ')
  if (!a.isLate) return `The grace period runs through ${a.graceEnd}.`
  return null
}

// Drafts waiting for Send or Skip, with today's amount and any reason Send is off.
export function listLateFees(data, today) {
  const ix = indexData(data)
  const out = []
  for (const [runKey, rows] of ix.fees) {
    if (rows.some(r => r.fields.Status !== 'draft')) continue // sent, paid, skipped or voided
    const row = rows.find(r => r.fields['Stripe Invoice ID']) || rows[0]
    const rentKey = runKey.slice(LATE_FEE_PREFIX.length)
    const rentRows = ix.rent.get(rentKey)
    const a = rentRows ? assess(rentRows, ix, today) : null
    const stripeInvoiceId = row.fields['Stripe Invoice ID'] || null
    const blocked = blockedReason(a, rentRows)
    const cents = blocked ? toCents(row.fields['Amount Due']) : a.feeCents
    out.push({
      runKey, rentKey, leaseInvoiceId: row.id, stripeInvoiceId, blocked, cents, amount: fromCents(cents),
      address: a?.address || '', payerName: a?.payerName || '',
      accountName: a?.accountName || row.fields['Stripe Account'] || '',
      rentDueDate: a?.dueDate || rentKey.split(':')[1] || null,
      graceEnd: a?.graceEnd || null,
      unpaid: fromCents(a?.unpaidCents || 0),
      lastError: row.fields['Failure Reason'] || '',
    })
  }
  return out.sort((x, y) => String(x.rentDueDate).localeCompare(String(y.rentDueDate)) || x.address.localeCompare(y.address))
}

// Sends one drafted fee. Order: check Airtable, check the rent invoice live in
// Stripe, write Airtable, then touch the fee invoice in Stripe.
export async function sendLateFee({ runKey, expectedCents, data, today, deps }) {
  const stop = (error, status = 'skipped') => ({ runKey, ok: false, status, error })
  const fee = listLateFees(data, today).find(x => x.runKey === runKey)
  if (!fee) return stop('This fee was already sent or skipped')
  if (fee.blocked) return stop(fee.blocked)
  if (expectedCents !== fee.cents) return stop('The fee changed since you opened this page. Refresh and check the amount.')

  const ix = indexData(data)
  const { rent, terms, unpaidCents, dueDate: rentDue } = assess(ix.rent.get(fee.rentKey), ix, today)
  const rf = rent.fields

  let stripe
  try {
    stripe = deps.stripeFor(rentAccountKey(fee.accountName))
  } catch (e) {
    return stop(e.message, 'error')
  }

  // The rent invoice itself, read live from the account that billed it, says who
  // pays and what is still owed. Airtable can lag behind Stripe.
  let live
  try {
    live = await stripe.invoices.retrieve(rf['Stripe Invoice ID'])
    if (live.metadata?.source !== 'shep_portal_rent' || live.metadata?.run_key !== fee.rentKey) {
      return stop('The Stripe invoice linked to this rent row is for something else. Nothing was sent.', 'error')
    }
    if (['paid', 'void', 'uncollectible'].includes(live.status)) {
      // Stripe's update never reached Airtable. Save it, so the portal agrees.
      const paidAt = live.status_transitions?.paid_at
      await deps.updateRecord(LEASE_INVOICE_TABLE, rent.id, {
        [LI.status]: live.status,
        ...(live.status === 'paid' ? { [LI_EXTRA.amountPaid]: fromCents(live.amount_paid) } : {}),
        ...(live.status === 'paid' && paidAt ? { [LI_EXTRA.paidDate]: centralToday(new Date(paidAt * 1000)) } : {}),
      })
    }
    if (live.status !== 'open') return stop(`Stripe shows this rent invoice as ${live.status}, so the fee was not sent.`)
    const pi = typeof live.payment_intent === 'string' ? live.payment_intent : live.payment_intent?.id
    const piStatus = pi ? (await stripe.paymentIntents.retrieve(pi)).status : null
    if (piStatus === 'processing' || piStatus === 'succeeded') {
      return stop('Stripe shows a payment for this rent on its way, so the fee was not sent.')
    }
  } catch (e) {
    return stop('Could not check the rent invoice in Stripe, so nothing was sent: ' + e.message, 'error')
  }
  if (!Number.isInteger(live.amount_remaining)) return stop('Stripe did not say how much rent is unpaid. Nothing was sent.', 'error')
  // Part payments and credits count as paid here, so the next look shows the same fee.
  const settled = live.total - live.amount_remaining
  if (settled > paidCents(rent)) {
    try {
      await deps.updateRecord(LEASE_INVOICE_TABLE, rent.id, { [LI_EXTRA.amountPaid]: fromCents(settled) })
    } catch (e) {
      return stop('Could not save the part payment, so nothing was sent: ' + e.message, 'error')
    }
  }
  const nowCents = lateFeeCents(Math.min(unpaidCents, live.amount_remaining), terms.flatFee, terms.capPct)
  if (nowCents !== fee.cents) {
    return stop(`Part of the rent was paid, so the fee is now ${fmtUsd(nowCents)}. Refresh and check it before you send.`)
  }

  let sent = false
  const stillDraft = rows => rows.length > 0 && rows.every(r => r.fields.Status === 'draft')
  try {
    const fresh = await deps.invoicesByRunKey(runKey)
    if (!stillDraft(fresh)) return stop('This fee was already sent or skipped')

    // Keep a due date from an earlier try, so a retry asks Stripe for the same invoice.
    const saved = fresh.find(r => r.id === fee.leaseInvoiceId)?.fields['Due Date']
    const dueDate = saved > today ? saved : addDays(today, LATE_FEE_DUE_DAYS)
    await deps.updateRecord(LEASE_INVOICE_TABLE, fee.leaseInvoiceId, {
      [LI.amountDue]: fromCents(fee.cents), [LI.dueDate]: dueDate, [LI.failureReason]: '',
    })

    let id = fee.stripeInvoiceId
    if (!id) id = (await stripe.invoices.search({ query: `metadata['run_key']:'${runKey}'` })).data[0]?.id
    if (!id) {
      id = (await stripe.invoices.create({
        customer: typeof live.customer === 'string' ? live.customer : live.customer.id,
        collection_method: 'send_invoice',
        due_date: dueDateUnixNoonCentral(dueDate),
        // false: Stripe never finalizes or emails a leftover draft on its own.
        auto_advance: false,
        pending_invoice_items_behavior: 'exclude',
        payment_settings: { payment_method_types: live.payment_settings?.payment_method_types || ['us_bank_account'] },
        description: `Late fee for ${fee.address}, rent due ${rentDue}`,
        metadata: {
          source: 'shep_portal_rent',
          kind: 'late_fee',
          lease_invoice_id: fee.leaseInvoiceId,
          schedule_id: first(rf['Rent Schedule']) || '',
          lease_id: first(rf['Lease Agreements']),
          property: fee.address,
          run_key: runKey,
          rent_invoice_id: live.id,
        },
      }, { idempotencyKey: `rent-${runKey}-${fee.cents}` })).id
    }
    await deps.updateRecord(LEASE_INVOICE_TABLE, fee.leaseInvoiceId, { [LI.stripeInvoiceId]: id })

    // Read it back: a found, saved or repeated invoice may be further along than a new one.
    let inv
    try {
      inv = await stripe.invoices.retrieve(id)
    } catch (e) {
      if (e.statusCode !== 404) throw e
      await deps.updateRecord(LEASE_INVOICE_TABLE, fee.leaseInvoiceId, { [LI.stripeInvoiceId]: '' })
      return stop('The Stripe draft for this fee was deleted. Tap Send again to make a new one. If this shows twice, try tomorrow.')
    }
    if (inv.metadata?.run_key !== runKey) throw new Error(`Stripe invoice ${id} belongs to something else`)
    if (inv.status === 'void') {
      await deps.updateRecord(LEASE_INVOICE_TABLE, fee.leaseInvoiceId, { [LI.status]: 'void' })
      return stop('This fee was voided in Stripe, so it stays off.')
    }
    if (inv.status === 'draft' && !inv.total) {
      await stripe.invoiceItems.create({
        customer: inv.customer, invoice: id, amount: fee.cents, currency: 'usd',
        description: `Late fee, rent due ${rentDue}, ${fee.address}`,
      }, { idempotencyKey: `rent-${id}-item-0` })
      inv = await stripe.invoices.retrieve(id)
    }
    // Nothing goes out at an amount other than the one on the button.
    if (inv.total !== fee.cents) {
      if (inv.status !== 'draft') {
        throw new Error(`An earlier try already made this fee in Stripe for ${fmtUsd(inv.total)} (${id}). Nothing was sent. Send or void that one in Stripe`)
      }
      await stripe.invoices.del(id)
      await deps.updateRecord(LEASE_INVOICE_TABLE, fee.leaseInvoiceId, { [LI.stripeInvoiceId]: '' })
      return stop('The fee changed after an earlier try, so the old Stripe draft was removed. Tap Send again.')
    }
    if (inv.status !== 'draft' && inv.status !== 'open' && inv.status !== 'paid') throw new Error(`Stripe shows this fee as ${inv.status}`)

    // Last look before the tenant can see it: another tab may have skipped or sent it.
    if (!stillDraft(await deps.invoicesByRunKey(runKey))) {
      if (inv.status === 'draft') await stripe.invoices.del(id)
      return stop('This fee was already sent or skipped')
    }
    if (inv.status === 'draft') {
      const due = dueDateUnixNoonCentral(dueDate)
      if (inv.due_date !== due) await stripe.invoices.update(id, { due_date: due })
      inv = await stripe.invoices.finalizeInvoice(id, { auto_advance: false })
    }
    if (inv.status === 'open') inv = await stripe.invoices.sendInvoice(id)
    sent = true

    await deps.updateRecord(LEASE_INVOICE_TABLE, fee.leaseInvoiceId, {
      [LI.hostedUrl]: inv.hosted_invoice_url || '',
      [LI.pdfUrl]: inv.invoice_pdf || '',
      [LI.issuedDate]: today,
      [LI.status]: inv.status === 'paid' ? 'paid' : 'open',
    })
    return { runKey, ok: true, status: inv.status, stripeInvoiceId: id, hostedUrl: inv.hosted_invoice_url || '' }
  } catch (e) {
    if (sent) return { runKey, ok: true, status: 'open', warning: 'The fee was sent, but the portal could not save that. Do not send it again; refresh in a minute.' }
    try {
      await deps.updateRecord(LEASE_INVOICE_TABLE, fee.leaseInvoiceId, { [LI.failureReason]: String(e.message).slice(0, 500) })
    } catch {
      // best effort: keep the original error as the result
    }
    return stop(e.message, 'error')
  }
}

// Skip for good: the row stays, voided, so its Run Key blocks any new fee.
export async function skipLateFee({ runKey, today, deps }) {
  const stop = error => ({ runKey, ok: false, status: 'skipped', error })
  const rows = await deps.invoicesByRunKey(runKey)
  if (!rows.length || rows.some(r => r.fields.Kind !== 'Late fee' || r.fields.Status !== 'draft')) {
    return stop('This fee was already sent or skipped')
  }
  // A send that stopped partway leaves an unsent Stripe draft. Remove it. One the
  // tenant can already pay is voided in Stripe, by hand.
  const started = rows.find(r => r.fields['Stripe Invoice ID'])
  if (started) {
    const id = started.fields['Stripe Invoice ID']
    try {
      const stripe = deps.stripeFor(rentAccountKey(started.fields['Stripe Account']))
      const inv = await stripe.invoices.retrieve(id)
      if (inv.status === 'draft') await stripe.invoices.del(id)
      else if (inv.status !== 'void') return stop(`This fee is already ${inv.status} in Stripe (${id}). Void it there instead.`)
    } catch (e) {
      if (e.statusCode !== 404) return stop('Could not check this fee in Stripe, so it was not skipped: ' + e.message)
    }
  }
  for (const r of rows) {
    await deps.updateRecord(LEASE_INVOICE_TABLE, r.id, {
      [LI.status]: 'void',
      [LI.notes]: [r.fields.Notes, `Late fee skipped in the portal on ${today}.`].filter(Boolean).join('\n'),
    })
  }
  return { runKey, ok: true, status: 'void' }
}

export const isLateFeeRunKey = v => typeof v === 'string' && RUN_KEY.test(v)

// Who may call what. The scheduler's key reaches the daily check and nothing
// else; every other call, and every person, has to be an admin.
export async function authorizeRentCall({ action, cronKeyValid, requireAdmin }) {
  if (cronKeyValid) return action === 'daily' ? null : { status: 403, error: 'The scheduler may only run the daily check' }
  try {
    await requireAdmin()
    return null
  } catch (e) {
    return { status: e.status || 401, error: e.message }
  }
}
