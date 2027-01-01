import { dueDateUnixNoonCentral, fmtUsd } from './rentMath.js'
import { buildPreview } from './rentPreview.js'
import { billingWindow, checkAlreadyBilled, isOtherShare } from './rentBilled.js'

export const LI = {
  rentSchedule: 'fldx6Lq5ARw3OS5Z0',
  runKey: 'fldnzOt8jrwPcd4gc',
  kind: 'fldZXTTcXtJwSmpLz',
  property: 'fldzZKeRI8XIjbpkh',
  status: 'fldW5SacGt9x4mUrR',
  stripeInvoiceId: 'fldBRwpxQ905vEbdg',
  amountDue: 'fldcVz4DyUfUujnrg',
  stripeAccount: 'fldGkXWpXyCRQOlrj',
  dueDate: 'fldMA9ch1JzEuqLqP',
  issuedDate: 'fldOCvMlVFOTO8DxI',
  leaseAgreements: 'fldEBid6WLOvoMOSB',
  tenant: 'fldN9rLoWUWUhGCqb',
  failureReason: 'fldcOi0SV4N9jQM0G',
  hostedUrl: 'fldn0VcBZoLhd20Y6',
  pdfUrl: 'fldB01ODjcCmzntck',
}
export const TENANT_STRIPE_CUSTOMER_ID = 'fldhczpBALyYrcrdl'
export const LEASE_INVOICE_TABLE = 'tblvBW1tHvXrjL6Go'
export const TENANTS_TABLE = 'tblcUBwyCHhyYzUEC'

export async function sendRentInvoices({ runKeys, expectedCents = {}, acceptedWarnings = [], data, today, deps, nowMs = () => Date.now() }) {
  const preview = buildPreview(data, today)
  const rowByKey = new Map(preview.rows.map(r => [r.runKey, r]))

  const uniqueRunKeys = [...new Set(runKeys)]
  const results = []

  for (const runKey of uniqueRunKeys) {
    const row = rowByKey.get(runKey)

    if (!row) {
      results.push({ runKey, ok: false, status: 'skipped', error: 'No longer due, or already sent' })
      continue
    }

    if (row.problems.length > 0) {
      results.push({ runKey, ok: false, status: 'skipped', error: row.problems.join('; ') })
      continue
    }

    if (expectedCents[runKey] !== undefined && expectedCents[runKey] !== row.cents) {
      results.push({ runKey, ok: false, status: 'skipped', error: 'Amount changed since the preview; refresh and try again' })
      continue
    }

    // A "may be the same month's rent" warning has to have been on his screen.
    const unseen = warnings => warnings.filter(w => !acceptedWarnings.includes(w.key))
    if (unseen(row.warnings).length > 0) {
      results.push({ runKey, ok: false, status: 'skipped', error: unseen(row.warnings).map(w => w.text).join(' ') + ' Refresh, check, then send again.' })
      continue
    }

    let stripe
    try {
      stripe = deps.stripeFor(row.account)
    } catch (e) {
      results.push({ runKey, ok: false, status: 'error', error: e.message })
      continue
    }

    // The start time stays on the row until the send is finished. It shows a send
    // that died, and tells another tab that this row is in use again.
    const mine = {
      [LI.amountDue]: row.cents / 100,
      [LI.tenant]: [row.payerId],
      [LI.property]: [row.propertyId],
      [LI.stripeAccount]: row.accountName,
      [LI.failureReason]: `Send started ${new Date(nowMs()).toISOString()} and has not finished`,
    }
    let leaseInvoiceId = row.resumeDraftId
    try {
      if (leaseInvoiceId) {
        await deps.updateRecord(LEASE_INVOICE_TABLE, leaseInvoiceId, mine)
      } else {
        const created = await deps.createRecord(LEASE_INVOICE_TABLE, {
          [LI.status]: 'draft',
          [LI.runKey]: row.runKey,
          [LI.kind]: 'Rent',
          [LI.dueDate]: row.dueDate,
          ...(row.scheduleId ? { [LI.rentSchedule]: [row.scheduleId] } : {}),
          [LI.leaseAgreements]: [row.leaseId],
          ...mine,
        })
        leaseInvoiceId = created.id
      }
    } catch (e) {
      results.push({ runKey, ok: false, status: 'error', error: 'Airtable: ' + e.message })
      continue
    }

    // Read the lease's invoices again now that this one has its own row. Another
    // tab may have billed this rent since the list was loaded. Two sends at the
    // same time each see the other's row here, so they can't both go on.
    let idem
    try {
      const { from, to } = billingWindow(row.dueDate, row.dueDay)
      const fresh = await deps.invoicesBetween(from, to)
      const again = checkAlreadyBilled(row, fresh, leaseInvoiceId)
      const news = unseen(again.warnings)
      let error = null
      if (again.billed) error = 'This rent was just sent from somewhere else.'
      else if (again.problem) error = again.problem
      else if (news.length > 0) error = news.map(w => w.text).join(' ')

      // A row voided in Airtable no longer counts as billed, but only Stripe knows
      // whether the tenant can still pay that invoice.
      const voided = fresh.filter(r => r.fields.Status === 'void' && r.fields['Stripe Invoice ID'] &&
        r.fields['Due Date'] === row.dueDate && (r.fields['Lease Agreements'] || []).includes(row.leaseId) && !isOtherShare(row, r.fields['Run Key']))
      for (const v of error ? [] : voided) {
        const id = v.fields['Stripe Invoice ID']
        if ((v.fields['Stripe Account'] || row.accountName) !== row.accountName) {
          error = `An earlier invoice for this rent (${id}) is in the ${v.fields['Stripe Account']} Stripe account. Make sure it is void there, then bill this one by hand.`
          break
        }
        let old = null
        try {
          old = await stripe.invoices.retrieve(id)
        } catch (e) {
          if (e.statusCode !== 404) throw e // deleted is fine, unreachable is not
        }
        if (old && !old.deleted && old.status !== 'void') {
          error = `Airtable says the earlier invoice (${id}) is void, but Stripe shows it as ${old.status}. ` +
            (old.status === 'paid' ? 'To charge this rent again, bill it by hand in Stripe.' : 'Void it in Stripe first.')
          break
        }
      }

      if (error) {
        // A new row never reached Stripe, so close it. A resumed one may have: leave it.
        if (row.resumeDraftId) error += ' An earlier try may have left a draft for it in Stripe: if so, delete that draft there.'
        await deps.updateRecord(LEASE_INVOICE_TABLE, leaseInvoiceId, {
          [LI.failureReason]: `Not sent: ${error}`.slice(0, 500),
          ...(row.resumeDraftId ? {} : { [LI.status]: 'void' }),
        })
        results.push({ runKey, ok: false, status: 'skipped', error })
        continue
      }
      // Stripe answers a repeated key with the first invoice for 24 hours. After a
      // voided one, the replacement needs its own key or it can't be made that day.
      const redo = voided.filter(r => r.fields['Run Key'] === row.runKey).length
      idem = `rent-${row.runKey}` + (redo ? `-after-void-${redo}` : '')
    } catch (e) {
      results.push({ runKey, ok: false, status: 'draft', error: 'Could not check for earlier invoices, so nothing was sent: ' + e.message })
      continue
    }

    let invoice
    let customerId
    let isNewInvoice = false
    try {
      let cust
      if (row.stripeCustomerId) {
        try {
          cust = await stripe.customers.retrieve(row.stripeCustomerId)
          if (!cust.deleted) {
            customerId = cust.id
          }
        } catch {
          // ignore, will search/create
        }
      }
      if (!customerId) {
        const list = await stripe.customers.list({ email: row.email, limit: 1 })
        if (list.data.length > 0) {
          customerId = list.data[0].id
        }
      }
      if (!customerId) {
        cust = await stripe.customers.create({
          name: row.payerName,
          email: row.email,
          metadata: { source: 'shep_portal_rent', airtable_tenant_id: row.payerId },
        }, { idempotencyKey: `rent-cust-${row.account}-${row.payerId}` })
        customerId = cust.id
      }

      if (customerId !== row.stripeCustomerId) {
        await deps.updateRecord(TENANTS_TABLE, row.payerId, { [TENANT_STRIPE_CUSTOMER_ID]: customerId })
      }

      const found = await stripe.invoices.search({ query: `metadata['run_key']:'${row.runKey}'` })
      invoice = found.data.find(i => i.status !== 'void') || null

      if (!invoice) {
        isNewInvoice = true
        invoice = await stripe.invoices.create({
          customer: customerId,
          collection_method: 'send_invoice',
          // Stripe rejects a due_date in the past (sending on the due day after noon Central).
          due_date: Math.max(dueDateUnixNoonCentral(row.dueDate), Math.floor(nowMs() / 1000) + 3600),
          auto_advance: true,
          pending_invoice_items_behavior: 'exclude',
          payment_settings: { payment_method_types: row.paymentMethods },
          description: `Rent for ${row.address}, due ${row.dueDate}`,
          metadata: {
            source: 'shep_portal_rent',
            lease_invoice_id: leaseInvoiceId,
            schedule_id: row.scheduleId || '',
            lease_id: row.leaseId,
            property: row.address,
            run_key: row.runKey,
          },
        }, { idempotencyKey: idem })
      }

      // Never report an earlier invoice as this rent unless it is this rent.
      if (!isNewInvoice && invoice.status !== 'draft' && (invoice.status !== 'open' || invoice.total !== row.cents)) {
        throw new Error(`Stripe already has an invoice for this rent (${invoice.id}): ${invoice.status}, ${fmtUsd(invoice.total)}. Nothing was sent; check it there`)
      }

      // A draft found by search may be left from a run that died before its
      // items were added. Add them only to an empty draft (a non-empty one that
      // doesn't match is stopped below), so a retry never finalizes a $0 invoice
      // and never doubles the items once Stripe's 24-hour idempotency window is gone.
      if (!isNewInvoice && invoice.status === 'draft' && !invoice.total) {
        isNewInvoice = true
      }

      if (isNewInvoice) {
        for (let i = 0; i < row.lines.length; i++) {
          const line = row.lines[i]
          await stripe.invoiceItems.create({
            customer: customerId,
            invoice: invoice.id,
            amount: line.cents,
            currency: 'usd',
            description: line.name,
          }, { idempotencyKey: `${idem}-item-${i}` })
        }
      }

      await deps.updateRecord(LEASE_INVOICE_TABLE, leaseInvoiceId, { [LI.stripeInvoiceId]: invoice.id })

      if (invoice.status === 'draft') {
        // Never finalize (and email) an invoice whose total isn't what the preview showed.
        const check = await stripe.invoices.retrieve(invoice.id)
        if (check.total !== row.cents) {
          throw new Error(`Stripe draft ${invoice.id} totals ${check.total} cents, expected ${row.cents}; check it in Stripe before sending`)
        }
        invoice = await stripe.invoices.finalizeInvoice(invoice.id)
      }
      if (invoice.status === 'open') {
        invoice = await stripe.invoices.sendInvoice(invoice.id)
      }

      await deps.updateRecord(LEASE_INVOICE_TABLE, leaseInvoiceId, {
        [LI.hostedUrl]: invoice.hosted_invoice_url || '',
        [LI.pdfUrl]: invoice.invoice_pdf || '',
        [LI.issuedDate]: today,
        // The amount Stripe confirmed above, in case another tab wrote a different one.
        [LI.amountDue]: row.cents / 100,
        [LI.status]: 'open',
        [LI.failureReason]: '',
      })

      results.push({ runKey, ok: true, status: 'open', stripeInvoiceId: invoice.id, hostedUrl: invoice.hosted_invoice_url || '' })
    } catch (e) {
      try {
        await deps.updateRecord(LEASE_INVOICE_TABLE, leaseInvoiceId, { [LI.failureReason]: String(e.message).slice(0, 500) })
      } catch {
        // best effort: keep the original Stripe error as the result
      }
      results.push({ runKey, ok: false, status: 'draft', error: e.message })
    }
  }

  return { results }
}