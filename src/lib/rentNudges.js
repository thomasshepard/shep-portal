// Late rent reminders: keeps the saved drafts in step with the rent invoices, and
// records what Thomas decides. Nothing here sends a message.
import { fetchAllRecords, PM_BASE_ID } from './airtable'
import { supabase } from './supabase'
import { RENT_TABLES, centralToday } from './rentInvoices'
import { planNudges } from '../../supabase/functions/_shared/rentNudges.js'

// Supabase says this when a table doesn't exist.
export const NOT_SET_UP = 'not-set-up'
function must({ data, error }) {
  if (!error) return data || []
  throw new Error(['42P01', 'PGRST205'].includes(error.code) ? NOT_SET_UP : error.message || String(error))
}

const readPM = async (table, fields) => {
  const { data, error } = await fetchAllRecords(table, fields ? { fields } : {}, PM_BASE_ID)
  if (error) throw new Error(error)
  return data
}

// Brings the saved reminders up to date, then returns the ones that wait on him
// and the tenants for the on/off list.
export async function syncNudges() {
  const existing = must(await supabase.from('rent_nudges').select('*'))
  const optOuts = must(await supabase.from('rent_nudge_optouts').select('tenant_id')).map(o => o.tenant_id)
  const [invoices, leases, units, tenants, properties, schedule] = await Promise.all([
    readPM(RENT_TABLES.leaseInvoice),
    readPM(RENT_TABLES.leaseAgreements, ['Property', 'Tenant Management', 'Status']),
    readPM(RENT_TABLES.rentalUnits, ['Property', 'Grace Period Days', 'Late Fee Amount', 'Late Fee Cap Percent']),
    readPM(RENT_TABLES.tenants, ['Name', 'Phone number', 'OK to Text', 'Email']),
    readPM(RENT_TABLES.property, ['Address']),
    readPM(RENT_TABLES.rentSchedule, ['Late Fee Override', 'Payer']),
  ])

  const { create, update } = planNudges({ invoices, leases, units, tenants, properties, schedule, existing, optOuts, today: centralToday() })
  if (create.length) {
    must(await supabase.from('rent_nudges').upsert(create, { onConflict: 'run_key,stage', ignoreDuplicates: true }))
  }
  for (const { id, from, patch } of update) {
    must(await supabase.from('rent_nudges').update(patch).eq('id', id).eq('status', from))
  }

  const nudges = must(await supabase.from('rent_nudges').select('*').in('status', ['pending', 'approved']).order('due_date'))
  const payers = new Set([
    ...leases.filter(l => l.fields.Status !== 'Closed').flatMap(l => l.fields['Tenant Management'] || []),
    ...schedule.flatMap(s => s.fields.Payer || []),
    ...optOuts,
  ])
  return {
    nudges,
    tenants: tenants.filter(t => payers.has(t.id))
      .map(t => ({ id: t.id, name: t.fields.Name || 'No name', on: !optOuts.includes(t.id) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }
}

export async function setReminders(tenant, on) {
  const table = supabase.from('rent_nudge_optouts')
  must(await (on ? table.delete().eq('tenant_id', tenant.id) : table.upsert({ tenant_id: tenant.id, tenant_name: tenant.name })))
}

const GONE = 'This reminder changed since you opened the page, or the rent was paid. Check it again.'

// Only from the status he was looking at, so two tabs can't both decide.
async function decide(id, from, patch) {
  const { data: { user } } = await supabase.auth.getUser()
  const rows = must(await supabase.from('rent_nudges')
    .update({ ...patch, decided_at: new Date().toISOString(), decided_by: user?.id ?? null })
    .eq('id', id).eq('status', from).select('id'))
  if (!rows.length) throw new Error(GONE)
}

// Looks at the invoice again first: the rent may have been paid since the page loaded.
export async function approveNudge(nudge, text) {
  const now = (await syncNudges()).nudges.find(n => n.id === nudge.id)
  if (now?.status !== 'pending' || now.body !== nudge.body || now.email !== nudge.email) throw new Error(GONE)
  await decide(nudge.id, 'pending', { status: 'approved', edited_body: text === nudge.body ? null : text })
}
export const skipNudge = n => decide(n.id, n.status, { status: 'skipped' })
export const markNudgeSent = n => decide(n.id, 'approved', { status: 'sent' })
export const noteNudgeOpened = async n =>
  must(await supabase.from('rent_nudges').update({ opened_at: new Date().toISOString() }).eq('id', n.id).eq('status', 'approved'))
