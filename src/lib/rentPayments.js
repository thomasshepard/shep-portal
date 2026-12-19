// Fetch side of the Lease Invoice -> legacy payments adapter (see _shared/rentPayments.js).
import { fetchAllRecords, PM_BASE_ID } from './airtable'
import { RENT_TABLES } from './rentInvoices'
import { leaseInvoicesToPayments } from '../../supabase/functions/_shared/rentPayments.js'

export { leaseInvoiceToPayment, leaseInvoicesToPayments, LEGACY_STATUS } from '../../supabase/functions/_shared/rentPayments.js'

// Fetch both tables and return payments in the legacy shape. Errors degrade to [].
export async function fetchRentInvoicePayments(leases = null) {
  const [inv, lse] = await Promise.all([
    fetchAllRecords(RENT_TABLES.leaseInvoice, {}, PM_BASE_ID),
    leases ? Promise.resolve({ data: leases }) : fetchAllRecords(RENT_TABLES.leaseAgreements, { fields: ['Property', 'Name'] }, PM_BASE_ID),
  ])
  if (inv.error || !inv.data) return []
  return leaseInvoicesToPayments(inv.data, lse.data || [])
}
