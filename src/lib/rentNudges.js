// Client side of late-rent nudge drafts: generate drafts into rent_nudges, then
// approve / edit / skip. Approving only records Thomas's OK; no message is sent
// from here. Drafts are emails he opens in his own mail app (or copies); a text
// stays an optional manual follow-up. Tenants can be switched off per tenant.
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

export async function listOptOuts() {
  const { data, error } = await supabase.from('rent_nudge_optouts').select('*').order('tenant_name')
  if (error) throw new Error(error.message)
  return data || []
}

export async function setOptOut(tenantId, tenantName, off) {
  const q = off
    ? supabase.from('rent_nudge_optouts').upsert({ tenant_id: tenantId, tenant_name: tenantName || '' })
    : supabase.from('rent_nudge_optouts').delete().eq('tenant_id', tenantId)
  const { error } = await q
  if (error) throw new Error(error.message)
  // Turning a tenant off also drops drafts still waiting for approval.
  if (off) {
    const { error: e2 } = await supabase.from('rent_nudges')
      .update({ status: 'cancelled', decided_at: new Date().toISOString() })
      .eq('tenant_id', tenantId).eq('status', 'pending')
    if (e2) throw new Error(e2.message)
  }
}

// Create any missing drafts and cancel pending ones whose invoice is no longer unpaid.
export async function syncNudges() {
  const [inv, lse, uni, ten, prp, all, outs] = await Promise.all([
    fetchAllRecords(RENT_TABLES.leaseInvoice, {}, PM_BASE_ID),
    fetchAllRecords(RENT_TABLES.leaseAgreements, { fields: ['Property', 'Tenant Management'] }, PM_BASE_ID),
    fetchAllRecords(RENT_TABLES.rentalUnits, { fields: ['Property', 'Grace Period Days', 'Late Fee Amount', 'Late Fee Cap Percent'] }, PM_BASE_ID),
    fetchAllRecords(RENT_TABLES.tenants, { fields: ['Name', 'Phone number', 'OK to Text', 'Email'] }, PM_BASE_ID),
    fetchAllRecords(RENT_TABLES.property, { fields: ['Address'] }, PM_BASE_ID),
    supabase.from('rent_nudges').select('lease_invoice_id, stage, status'),
    supabase.from('rent_nudge_optouts').select('tenant_id'),
  ])
  for (const r of [inv, lse, uni, ten, prp]) if (r.error) throw new Error(r.error)
  if (all.error) throw new Error(all.error.message)
  if (outs.error) throw new Error(outs.error.message)

  const { drafts, cancelIds } = buildNudgeDrafts({
    invoices: inv.data, leases: lse.data, units: uni.data, tenants: ten.data, properties: prp.data,
    existing: all.data,
    pending: all.data.filter(n => n.status === 'pending'),
    optOuts: outs.data.map(o => o.tenant_id),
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

// Tenants on a current lease, for the on/off list.
export async function listLeaseTenants() {
  const [lse, ten] = await Promise.all([
    fetchAllRecords(RENT_TABLES.leaseAgreements, { fields: ['Tenant Management', 'Status'] }, PM_BASE_ID),
    fetchAllRecords(RENT_TABLES.tenants, { fields: ['Name'] }, PM_BASE_ID),
  ])
  if (lse.error) throw new Error(lse.error)
  if (ten.error) throw new Error(ten.error)
  const ids = new Set(lse.data.filter(l => l.fields.Status !== 'Closed').flatMap(l => l.fields['Tenant Management'] || []))
  return ten.data.filter(t => ids.has(t.id)).map(t => ({ id: t.id, name: t.fields.Name || '' }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export const approveNudge = (id, editedBody) => decide(id, { status: 'approved', ...(editedBody != null ? { edited_body: editedBody } : {}) })
export const skipNudge = id => decide(id, { status: 'skipped' })
