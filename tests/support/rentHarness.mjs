// Test harness for rent invoicing: an in-memory Airtable (Property Management
// base tables the rent code touches) and a small stateful fake Stripe per
// account, so the real send and webhook code can run end to end with no keys.
//
// Not a test file itself (no .test. in the name), so `node --test tests/`
// only loads it through the scenario tests.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { LI, LEASE_INVOICE_TABLE, TENANTS_TABLE, TENANT_STRIPE_CUSTOMER_ID } from '../../supabase/functions/_shared/rentSend.js'
import { LI_EXTRA } from '../../supabase/functions/_shared/rentWebhook.js'

export const rec = (id, fields) => ({ id, fields })

// Lease Invoice: writes use field IDs, reads come back keyed by name (like Airtable).
const LI_NAMES = {
  [LI.rentSchedule]: 'Rent Schedule',
  [LI.runKey]: 'Run Key',
  [LI.kind]: 'Kind',
  [LI.property]: 'Property',
  [LI.status]: 'Status',
  [LI.stripeInvoiceId]: 'Stripe Invoice ID',
  [LI.amountDue]: 'Amount Due',
  [LI.stripeAccount]: 'Stripe Account',
  [LI.dueDate]: 'Due Date',
  [LI.issuedDate]: 'Issued Date',
  [LI.leaseAgreements]: 'Lease Agreements',
  [LI.tenant]: 'Tenant',
  [LI.failureReason]: 'Failure Reason',
  [LI.hostedUrl]: 'Stripe Hosted URL',
  [LI.pdfUrl]: 'Stripe PDF URL',
  [LI.notes]: 'Notes',
  [LI_EXTRA.amountPaid]: 'Amount Paid',
  [LI_EXTRA.paidDate]: 'Paid Date',
  [LI_EXTRA.lastWebhookEvent]: 'Last Webhook Event',
  [LI_EXTRA.lastWebhookAt]: 'Last Webhook At',
}
const TENANT_NAMES = { [TENANT_STRIPE_CUSTOMER_ID]: 'Stripe Customer ID' }

function toNames(fields, names, table) {
  const out = {}
  for (const [k, v] of Object.entries(fields)) {
    if (!(k in names)) throw new Error(`Unexpected field ${k} written to ${table}`)
    out[names[k]] = v
  }
  return out
}

export class FakeAirtable {
  constructor(data) {
    this.data = structuredClone(data)
    this.data.invoices ??= []
    this.writes = []
    this.nextId = 1
    this.failNextCreate = false
  }

  snapshot() {
    return structuredClone(this.data)
  }

  // Lease Invoice rows due between two dates, as rent-invoices reads them back.
  async invoicesBetween(from, to) {
    return structuredClone(this.data.invoices.filter(r => r.fields['Due Date'] > from && r.fields['Due Date'] < to))
  }

  async createRecord(table, fields) {
    this.writes.push({ op: 'create', table, fields })
    if (table !== LEASE_INVOICE_TABLE) throw new Error(`Rent code may only create Lease Invoice rows, not ${table}`)
    if (this.failNextCreate) { this.failNextCreate = false; throw new Error('Airtable down') }
    const id = `recLI${String(this.nextId++).padStart(12, '0')}`
    this.data.invoices.push(rec(id, toNames(fields, LI_NAMES, table)))
    return { id }
  }

  async updateRecord(table, id, fields) {
    this.writes.push({ op: 'update', table, id, fields })
    if (table === LEASE_INVOICE_TABLE) {
      const r = this.data.invoices.find(x => x.id === id)
      if (!r) throw new Error(`No Lease Invoice ${id}`)
      Object.assign(r.fields, toNames(fields, LI_NAMES, table))
      return
    }
    if (table === TENANTS_TABLE) {
      const r = this.data.tenants.find(x => x.id === id)
      if (!r) throw new Error(`No tenant ${id}`)
      Object.assign(r.fields, toNames(fields, TENANT_NAMES, table))
      return
    }
    throw new Error(`Rent code may not write to ${table}`)
  }

  invoice(runKey) {
    return this.data.invoices.find(r => r.fields['Run Key'] === runKey) || null
  }

  // Every row with this Run Key, as rent-invoices reads them back before a write.
  async invoicesByRunKey(runKey) {
    return structuredClone(this.data.invoices.filter(r => r.fields['Run Key'] === runKey))
  }

  // Deps shape the stripe-rent-webhook function builds around Airtable.
  webhookDeps(stripeByAccount, account) {
    return {
      getRecord: async id => {
        const r = this.data.invoices.find(x => x.id === id)
        return r ? { id: r.id, fields: { ...r.fields } } : null
      },
      findByStripeInvoiceId: async sid => {
        const r = this.data.invoices.find(x => x.fields['Stripe Invoice ID'] === sid)
        return r ? { id: r.id, fields: { ...r.fields } } : null
      },
      updateRecord: async (id, fields) => this.updateRecord(LEASE_INVOICE_TABLE, id, fields),
      invoiceIdForCharge: async chargeId => {
        try {
          const ch = await stripeByAccount[account].charges.retrieve(chargeId)
          return typeof ch.invoice === 'string' ? ch.invoice : ch.invoice?.id ?? null
        } catch {
          return null
        }
      },
    }
  }
}

// A minimal, stateful Stripe stand-in for one account. It only implements the
// calls rentSend.js makes, and honours idempotency keys the way Stripe does
// (same key + same call = same object back, nothing new made; same key with
// different params = an error).
export class FakeStripe {
  constructor(account) {
    this.account = account
    this.customers_ = new Map()
    this.invoices_ = new Map()
    this.charges_ = new Map()
    this.intents_ = new Map()
    this.items = []
    this.idem = new Map()
    this.calls = []
    this.n = 1
    this.nowSec = 0 // set it to make past due dates fail, as Stripe does
    this.searchIndexLags = false // true = search can't see invoices yet (Stripe search lag)
    const self = this

    this.customers = {
      retrieve: async id => {
        self.calls.push('customers.retrieve')
        const c = self.customers_.get(id)
        if (!c) { const e = new Error(`No such customer: '${id}'`); e.statusCode = 404; throw e }
        return c
      },
      list: async ({ email }) => {
        self.calls.push('customers.list')
        return { data: [...self.customers_.values()].filter(c => c.email === email).slice(0, 1) }
      },
      create: async (params, opts) => self.once('customers.create', params, opts, () => {
        const c = { id: `cus_${self.account}_${self.n++}`, ...params }
        self.customers_.set(c.id, c)
        return c
      }),
    }

    this.invoices = {
      search: async ({ query }) => {
        self.calls.push('invoices.search')
        if (self.searchIndexLags) return { data: [] }
        const m = query.match(/metadata\['run_key'\]:'([^']+)'/)
        return { data: [...self.invoices_.values()].filter(i => i.metadata.run_key === m?.[1]) }
      },
      create: async (params, opts) => self.once('invoices.create', params, opts, () => {
        if (!self.customers_.has(params.customer)) throw new Error(`No such customer in ${self.account}: ${params.customer}`)
        const id = `in_${self.account}_${self.n++}`
        const inv = {
          id,
          object: 'invoice',
          status: 'draft',
          total: 0,
          amount_paid: 0,
          ...params,
          metadata: { ...params.metadata },
          hosted_invoice_url: `https://invoice.stripe.test/${id}`,
          invoice_pdf: `https://pay.stripe.test/${id}.pdf`,
          sent: false,
        }
        self.invoices_.set(id, inv)
        return { ...inv }
      }),
      retrieve: async id => {
        self.calls.push('invoices.retrieve')
        const inv = self.invoices_.get(id)
        if (!inv) { const e = new Error(`No such invoice: '${id}'`); e.statusCode = 404; throw e }
        return { ...inv, amount_remaining: inv.total - inv.amount_paid - (inv.credited || 0) }
      },
      update: async (id, params) => {
        self.calls.push('invoices.update')
        const inv = self.invoices_.get(id)
        if (inv.status !== 'draft') throw new Error('Finalized invoices cannot be edited')
        return { ...Object.assign(inv, params) }
      },
      del: async id => {
        self.calls.push('invoices.del')
        if (self.invoices_.get(id)?.status !== 'draft') throw new Error('Only drafts can be deleted')
        self.invoices_.delete(id)
        return { id, deleted: true }
      },
      finalizeInvoice: async id => {
        self.calls.push('invoices.finalizeInvoice')
        const inv = self.invoices_.get(id)
        if (inv.status !== 'draft') throw new Error('Invoice is not a draft')
        if (inv.due_date <= self.nowSec) throw new Error('due_date must be in the future')
        inv.status = 'open'
        inv.payment_intent = `pi_${self.n++}`
        self.intents_.set(inv.payment_intent, { id: inv.payment_intent, status: 'requires_payment_method' })
        return { ...inv }
      },
      sendInvoice: async id => {
        self.calls.push('invoices.sendInvoice')
        const inv = self.invoices_.get(id)
        if (inv.status !== 'open') throw new Error('Only open invoices can be sent')
        inv.sent = true
        inv.emails = (inv.emails || 0) + 1
        return { ...inv }
      },
    }

    this.invoiceItems = {
      create: async (params, opts) => self.once('invoiceItems.create', params, opts, () => {
        const inv = self.invoices_.get(params.invoice)
        if (!inv || inv.status !== 'draft') throw new Error('Items can only go on a draft invoice')
        if (inv.customer !== params.customer) throw new Error('Item customer does not match invoice')
        inv.total += params.amount
        const item = { id: `ii_${self.n++}`, ...params }
        self.items.push(item)
        return item
      }),
    }

    this.paymentIntents = {
      retrieve: async id => {
        self.calls.push('paymentIntents.retrieve')
        return { ...self.intents_.get(id) }
      },
    }

    this.charges = {
      retrieve: async id => {
        self.calls.push('charges.retrieve')
        const ch = self.charges_.get(id)
        if (!ch) throw new Error(`No such charge: ${id}`)
        return ch
      },
    }
  }

  once(name, params, opts, make) {
    this.calls.push(name)
    const key = opts?.idempotencyKey
    const seen = key && this.idem.get(`${name}:${key}`)
    if (seen) {
      if (seen.params !== JSON.stringify(params)) throw new Error('Keys for idempotent requests can only be used with the same parameters they were first used with')
      return { ...seen.out }
    }
    const out = make()
    if (key) this.idem.set(`${name}:${key}`, { out: { ...out }, params: JSON.stringify(params) })
    return { ...out }
  }

  allInvoices() {
    return [...this.invoices_.values()]
  }

  // Make an invoice that the portal did not create (hand-made in the dashboard).
  addHandMadeInvoice(overrides = {}) {
    const id = `in_${this.account}_${this.n++}`
    const inv = { id, object: 'invoice', status: 'open', total: 50000, amount_paid: 0, metadata: {}, ...overrides }
    this.invoices_.set(id, inv)
    return inv
  }

  // ---- Events, shaped like API version 2024-12-18.acacia (what the code pins). ----
  // basil=true drops `invoice` from PaymentIntent and Charge, as 2025-03-31.basil
  // and later do, to show what happens if the webhook endpoint is on a newer version.
  event(type, object, created = 1767000000) {
    return { id: `evt_${this.n++}`, object: 'event', type, created, data: { object } }
  }

  // Tenant starts a bank payment. Stripe knows right away; Airtable only after the event.
  startBankPayment(invoiceId) {
    this.intents_.get(this.invoices_.get(invoiceId).payment_intent).status = 'processing'
  }

  // Money that arrived for only part of the invoice.
  payPart(invoiceId, cents) {
    this.invoices_.get(invoiceId).amount_paid += cents
  }

  processing(invoiceId, { basil = false } = {}) {
    const pi = { id: `pi_${this.n++}`, object: 'payment_intent', status: 'processing' }
    if (!basil) pi.invoice = invoiceId
    return this.event('payment_intent.processing', pi)
  }

  paid(invoiceId, paidAtUnix) {
    const inv = this.invoices_.get(invoiceId)
    inv.status = 'paid'
    inv.amount_paid = inv.total
    inv.status_transitions = { paid_at: paidAtUnix }
    const ch = { id: `ch_${this.n++}`, object: 'charge', invoice: invoiceId, amount: inv.total }
    this.charges_.set(ch.id, ch)
    inv._charge = ch.id
    return this.event('invoice.paid', { ...inv })
  }

  paymentFailed(invoiceId) {
    const inv = this.invoices_.get(invoiceId)
    // Stripe keeps a send_invoice invoice open after a failed attempt; the tenant can pay again.
    return this.event('invoice.payment_failed', { ...inv, attempt_count: 1, last_finalization_error: null })
  }

  sentEvent(invoiceId) {
    return this.event('invoice.sent', { ...this.invoices_.get(invoiceId) })
  }

  voided(invoiceId) {
    const inv = this.invoices_.get(invoiceId)
    inv.status = 'void'
    return this.event('invoice.voided', { ...inv })
  }

  refunded(invoiceId, { amount, basil = false } = {}) {
    const inv = this.invoices_.get(invoiceId)
    const ch = { ...this.charges_.get(inv._charge), amount_refunded: amount ?? inv.total, refunded: (amount ?? inv.total) === inv.total }
    if (basil) delete ch.invoice
    return this.event('charge.refunded', ch)
  }

  disputed(invoiceId) {
    const inv = this.invoices_.get(invoiceId)
    return this.event('charge.dispute.created', { id: `dp_${this.n++}`, object: 'dispute', charge: inv._charge, amount: inv.total })
  }
}

// ---- Stripe webhook signatures (documented scheme: t=<unix>,v1=<hex HMAC-SHA256 of "t.payload">) ----
export function signStripe(payload, secret, t = Math.floor(Date.now() / 1000)) {
  const sig = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')
  return `t=${t},v1=${sig}`
}

// Same checks as stripe.webhooks.constructEventAsync: header parts, HMAC match,
// timestamp within 5 minutes. The deployed function uses the Stripe SDK for this.
export async function verifyStripe(payload, header, secret, toleranceSec = 300, nowSec = Math.floor(Date.now() / 1000)) {
  const parts = Object.fromEntries(String(header).split(',').map(p => p.split('=')))
  const t = Number(parts.t)
  if (!t || !parts.v1) throw new Error('Unable to extract timestamp and signatures from header')
  const expected = createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex')
  const a = Buffer.from(expected)
  const b = Buffer.from(parts.v1)
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error('No signatures found matching the expected signature for payload')
  if (Math.abs(nowSec - t) > toleranceSec) throw new Error('Timestamp outside the tolerance zone')
  return JSON.parse(payload)
}

// Test-mode secrets the scenarios use (fake values, not real Stripe secrets).
export const TEST_SECRETS = {
  STRIPE_EAST_MEADOW_WEBHOOK_SECRET: 'whsec_test_east_meadow',
  STRIPE_SHEPARD_HOLDINGS_WEBHOOK_SECRET: 'whsec_test_shepard_holdings',
}
