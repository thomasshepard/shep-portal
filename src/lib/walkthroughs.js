import { fetchAllRecords, updateRecord, PM_BASE_ID } from './airtable'
import { WALKTHROUGH_TABLE, normalizeWalkthrough, sortNewestFirst } from './walkthroughFormat'

export { normalizeWalkthrough }

// propertyId: records linked to that property. 'unmatched': records still waiting for a property.
export async function fetchWalkthroughs(propertyId) {
  const { data, error } = await fetchAllRecords(WALKTHROUGH_TABLE, {}, PM_BASE_ID)
  if (error) throw new Error(error)
  const all = (data || []).map(normalizeWalkthrough)
  const list = propertyId === 'unmatched'
    ? all.filter(w => w.propertyIds.length === 0 && w.status !== 'Failed')
    : all.filter(w => w.propertyIds.includes(propertyId))
  return sortNewestFirst(list)
}

export async function fetchFailedWalkthroughs() {
  const { data, error } = await fetchAllRecords(WALKTHROUGH_TABLE, { filterByFormula: `{Status}='Failed'` }, PM_BASE_ID)
  if (error) throw new Error(error)
  return sortNewestFirst((data || []).map(normalizeWalkthrough))
}

export async function markReviewed(id) {
  const { error } = await updateRecord(WALKTHROUGH_TABLE, id, { Status: 'Reviewed' }, PM_BASE_ID)
  if (error) throw new Error(error)
}

export async function linkToProperty(id, propertyId) {
  const { error } = await updateRecord(WALKTHROUGH_TABLE, id, { Property: [propertyId], Status: 'Needs review' }, PM_BASE_ID)
  if (error) throw new Error(error)
}
