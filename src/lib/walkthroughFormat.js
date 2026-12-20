// Pure helpers for Walkthroughs records (kept free of imports so node tests can load them).
export const WALKTHROUGH_TABLE = 'tblJpPZcv6YBH6NFT'

const arr = v => (Array.isArray(v) ? v : [])

// Airtable record -> plain object the panel renders.
export function normalizeWalkthrough(rec) {
  const f = rec.fields || {}
  const low = Number(f['Repair Total Low'])
  const high = Number(f['Repair Total High'])
  const hasTotals = Number.isFinite(low) && Number.isFinite(high) && (low > 0 || high > 0)
  const frameLinks = String(f['Frame Links'] || '').split('\n').map(s => s.trim()).filter(Boolean)
  return {
    id: rec.id,
    name: f.Name || 'Walkthrough',
    type: f.Type || '',
    isDeal: f.Type === 'Deal walkthrough',
    status: f.Status || 'Needs review',
    propertyIds: arr(f.Property),
    addressHeard: f['Address Heard'] || '',
    videoLink: f['Video Link'] || '',
    folderLink: f['Folder Link'] || '',
    summary: f.Summary || '',
    repairList: f['Repair List'] || '',
    repairRange: hasTotals ? { low, high } : null,
    punchList: f['Punch List'] || '',
    listingDraft: f['Listing Draft'] || '',
    showingSlots: String(f['Showing Slots'] || '').split('\n').map(s => s.trim()).filter(Boolean),
    frameLinks,
    error: f.Error || '',
    processedAt: f['Processed At'] || '',
  }
}

export const sortNewestFirst = list => [...list].sort((a, b) => String(b.processedAt).localeCompare(String(a.processedAt)))
