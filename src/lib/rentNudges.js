// Client side of late-rent nudge drafts: generate drafts into rent_nudges, then
// approve / edit / skip. Approving only records Thomas's OK; no message is sent
// from here. He copies the text or opens it in Messages himself.
import { fetchAllRecords, PM_BASE_ID } from './airtable'
import { supabase } from './supabase'
import { RENT_TABLES } from './rentInvoices'
import { buildNudgeDrafts } from '../../supabase/functions/_shared/rentNudges.js'

export { nudgeStage, composeNudge } from '../../supabase/functions/_shared/rentNudges.js'

const todayCentral = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date())

export async function listNudges(statuses = ['pending', 'approved']) {
  const { data, error } = await supabase
    .from('rent_nudges').select('*').in('status', statuses).order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data || []
}

// Create any missing drafts and cancel pending ones whose invoice is no longer unpaid.
export async function syncNudges() {
  const [inv, lse, uni, ten, prp, all] = await Promise.all([
    fetchAllRecords(RENT_TABLES.leaseInvoice, {}, PM_BASE_ID),
    fetchAllRecords(RENT_TABLES.leaseAgreements, { fields: ['Property', 'Tenant Management'] }, PM_BASE_ID),
    fetchAllRecords(RENT_TABLES.rentalUnits, { fields: ['Property', 'Grace Period Days', 'Late Fee Amount', 'Late Fee Cap Percent'] }, PM_BASE_ID),
    fetchAllRecords(RENT_TABLES.tenants, { fields: ['Name', 'Phone number', 'OK to Text'] }, PM_BASE_ID),
    fetchAllRecords(RENT_TABLES.property, { fields: ['Address'] }, PM_BASE_ID),
    supabase.from('rent_nudges').select('lease_invoice_id, stage, status'),
  ])
  for (const r of [inv, lse, uni, ten, prp]) if (r.error) throw new Error(r.error)
  if (all.error) throw new Error(all.error.message)

  const { drafts, cancelIds } = buildNudgeDrafts({
    invoices: inv.data, leases: lse.data, units: uni.data, tenants: ten.data, properties: prp.data,
    existing: all.data,
    pending: all.data.filter(n => n.status === 'pending'),
    today: todayCentral(),
  })

  if (drafts.length) {
    const { error } = await supabase.from('rent_nudges').upsert(drafts, { onConflict: 'lease_invoice_id,stage', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
  }
  if (cancelIds.length) {
    const { error } = await supabase.from('rent_nudges')
      .update({ status: 'cancelled', decided_at: new Date().toISOString() })
      .in('lease_invoice_id', cancelIds).eq('status', 'pending')
    if (error) throw new Error(error.message)
  }
  return listNudges()
}

async function decide(id, patch) {
  const { data: { user } } = await supabase.auth.getUser()
  const { error } = await supabase.from('rent_nudges')
    .update({ ...patch, decided_at: new Date().toISOString(), decided_by: user?.id ?? null })
    .eq('id', id).eq('status', 'pending')
  if (error) throw new Error(error.message)
}

export const approveNudge = (id, editedBody) => decide(id, { status: 'approved', ...(editedBody != null ? { edited_body: editedBody } : {}) })
export const skipNudge = id => decide(id, { status: 'skipped' })
