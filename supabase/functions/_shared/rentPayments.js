// Pure adapter (no imports) so the browser and the Deno edge functions share it.
// Lease Invoice rows -> legacy "Invoices Payments" record shape.
const arr = v => (Array.isArray(v) ? v : [])

// Lease Invoice status -> legacy status. null = not a payment obligation (hide).
export const LEGACY_STATUS = {
  open: 'Open',
  processing: 'Payment on process',
  paid: 'Paid',
  failed: 'Open',
  past_due: 'Past Due',
  'past due': 'Past Due',
  disputed: 'Past Due',
  void: 'Voided',
  uncollectible: 'Voided',
  refunded: 'Voided',
  skipped: 'Voided',
  draft: null,
}

// leaseUnitMap: lease record id -> { units: Rental Unit ids, name: lease name }
export function leaseInvoiceToPayment(rec, leaseUnitMap) {
  const f = rec.fields || {}
  const raw = String(f.Status || '').trim()
  if (!(raw.toLowerCase() in LEGACY_STATUS)) return null
  const status = LEGACY_STATUS[raw.toLowerCase()]
  if (status === null) return null
  // Rent only: late fees and other kinds follow their own rules later.
  if (f.Kind && f.Kind !== 'Rent') return null

  const leaseId = arr(f['Lease Agreements'])[0]
  const info = leaseUnitMap.get(leaseId) || { units: [], name: '' }
  const units = info.units
  const due = f['Due Date'] || null
  const month = due
    ? new Date(due + 'T12:00:00Z').toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    : ''
  return {
    id: rec.id,
    source: 'lease-invoice',
    fields: {
      Status: status,
      'Due Date': due,
      Amount: f['Amount Due'] ?? 0,
      Property: units,
      'Month Due': month,
      Name: month ? `Rent ${month}` : 'Rent',
      'Property Name': info.name ? [info.name] : [],
    },
  }
}

export function leaseInvoicesToPayments(invoices, leases) {
  const map = new Map((leases || []).map(l => [l.id, { units: arr(l.fields?.Property), name: l.fields?.Name || '' }]))
  return (invoices || []).map(r => leaseInvoiceToPayment(r, map)).filter(Boolean)
}

