// Architecture page data. Admin-only table with RLS; see the migration.
import { supabase } from './supabase'

const TABLE = 'architecture_entries'
const COLS = 'id, title, entry_date, notes, diagram_svg, created_at, updated_at'

export async function listEntries() {
  const { data, error } = await supabase.from(TABLE).select(COLS)
    .order('entry_date', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw error
  return data || []
}

export async function saveEntry({ id, title, entry_date, notes, diagram_svg }) {
  const row = {
    title: title.trim(), entry_date, notes: notes || '', diagram_svg: (diagram_svg || '').trim(),
  }
  if (id) {
    const { error } = await supabase.from(TABLE).update({ ...row, updated_at: new Date().toISOString() }).eq('id', id)
    if (error) throw error
  } else {
    const { error } = await supabase.from(TABLE).insert(row)
    if (error) throw error
  }
}

export async function deleteEntry(id) {
  const { error } = await supabase.from(TABLE).delete().eq('id', id)
  if (error) throw error
}
