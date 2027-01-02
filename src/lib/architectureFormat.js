// Pure helpers for the Architecture page (no imports, so node tests can load them).
export const MAX_SVG_CHARS = 400000

// Newest first: by entry date, then by created time.
export function sortEntries(list) {
  return [...list].sort((a, b) => {
    const d = String(b.entry_date || '').localeCompare(String(a.entry_date || ''))
    if (d !== 0) return d
    return String(b.created_at || '').localeCompare(String(a.created_at || ''))
  })
}

// True when the table itself doesn't exist, so the migration hasn't been run.
// PGRST205 comes from Supabase's API, 42P01 from Postgres.
export function isMissingTable(err) {
  return err?.code === 'PGRST205' || err?.code === '42P01'
}

// Returns '' when ok, else a message. Empty diagram is allowed.
export function validateEntry({ title, entry_date, diagram_svg }) {
  if (!String(title || '').trim()) return 'Title is required'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(entry_date || ''))) return 'Date is required'
  const svg = String(diagram_svg || '').trim()
  if (svg) {
    if (svg.length > MAX_SVG_CHARS) return 'Diagram is too large'
    if (!/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(svg)) return 'Diagram must be SVG markup starting with <svg'
  }
  return ''
}

// SVG is shown only as an <img> data URL, so scripts inside it never run
// and it is never injected into the page.
export function svgDataUrl(svg) {
  const s = String(svg || '').trim()
  if (!s) return ''
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`
}

export function fmtEntryDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
  if (!m) return ''
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    .toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}
