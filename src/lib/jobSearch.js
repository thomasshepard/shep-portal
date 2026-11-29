// Job Search module — Airtable helpers for the Job Search base.
// Reads and writes by field ID (returnFieldsByFieldId=true), like recipes.js.
// Airtable formulas need field names, so the filters use {Profile}, {Pipeline Stage}, {Applied On}.

import { airtableFetch } from './airtable.js'

export const JOB_SEARCH_BASE_ID = 'appTKrK6g1IeVFEm0'
export const JOB_POSTINGS_TABLE = 'tblNWytpOLiDYdboT'

export const FIELDS = {
  PROFILE:          'fld3rnXFdvN86ugse', // single select: Thomas, Tony
  TITLE:            'fldCpdnYeEQ9XN0bQ',
  COMPANY:          'fldU6FAc03xbu30XW',
  PAY:              'fldFbdZ4mvgdkLjUC',
  STAGE:            'fldkPKbYNGBsGdBZO', // New, Needs review, Approved, Letter ready, Applied, Skipped, Removed
  FIT_SUMMARY:      'fldhQpqXiVwS1E7zJ',
  LIVE_CHECK:       'fldvz0VYiJymyMl3b', // Live, Removed or Expired, Can't confirm
  LIVE_CHECKED_ON:  'fldSR2EPaKrdjDdpV',
  EMPLOYER_LINK:    'fldY8cooCDcpKOf30',
  JOB_LINK:         'fldlwHOw3qG2cHXqW',
  COVER_LETTER_PDF: 'fldidPR1ND5Ap8OkH',
  APPLIED_ON:       'fldl2ueFfxpKDvjbp',
  CREATED:          'fld0RHYsHQgINeRFo',
  SKIP_REASON:      'fldHekM3X9AVP8faT',
  STATUS:           'fldXI8oPEbd5abHkx', // "Not Relevant", "Applied"
}

export const SKIP_REASONS = [
  'Senior title',
  'Salesforce heavy',
  'Not remote or local',
  'Outside US',
  'Wrong field',
  'Clearance or federal',
  'Pay too low',
  'Already applied',
  'Duplicate',
  'On skip list',
  'Posting removed',
]

export const LIVE_BADGE = {
  'Live':               'bg-green-100 text-green-700',
  "Can't confirm":      'bg-amber-100 text-amber-700',
  'Removed or Expired': 'bg-red-100 text-red-700',
}

const URL_BASE = `https://api.airtable.com/v0/${JOB_SEARCH_BASE_ID}/${JOB_POSTINGS_TABLE}`
const PROFILE = '{Profile} = "Thomas"'

/** Today's date in America/Chicago as YYYY-MM-DD. */
export function centralToday(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

/** A YYYY-MM-DD date moved by `days`. */
export function shiftDate(ymd, days) {
  const d = new Date(`${ymd}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export const FILTERS = {
  needsReview: () => `AND(${PROFILE}, OR({Pipeline Stage} = "Needs review", {Pipeline Stage} = "Approved"))`,
  letterReady: () => `AND(${PROFILE}, {Pipeline Stage} = "Letter ready")`,
  // Applied On within the last 30 days, the cutoff day included.
  applied: (today = centralToday()) => `AND(${PROFILE}, {Pipeline Stage} = "Applied", IS_AFTER({Applied On}, "${shiftDate(today, -31)}"))`,
}

async function fetchJobPostings(filterByFormula, sortField) {
  const params = new URLSearchParams()
  params.set('filterByFormula', filterByFormula)
  params.set('sort[0][field]', sortField)
  params.set('sort[0][direction]', 'desc')
  params.set('returnFieldsByFieldId', 'true')
  for (const id of Object.values(FIELDS)) params.append('fields[]', id)

  const records = []
  let offset
  do {
    if (offset) params.set('offset', offset)
    const res = await airtableFetch(`${URL_BASE}?${params}`)
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json?.error?.message || json?.error || `Airtable error ${res.status}`)
    records.push(...(json.records || []))
    offset = json.offset
  } while (offset)
  return records
}

/** The three lists the page shows, Thomas's rows only. */
export async function fetchJobLists() {
  const [needsReview, letterReady, applied] = await Promise.all([
    fetchJobPostings(FILTERS.needsReview(), FIELDS.CREATED),
    fetchJobPostings(FILTERS.letterReady(), FIELDS.CREATED),
    fetchJobPostings(FILTERS.applied(), FIELDS.APPLIED_ON),
  ])
  return { needsReview, letterReady, applied }
}

/** PATCH only the given fields on one posting. Never deletes. */
export async function updateJobPosting(recordId, fields) {
  const res = await airtableFetch(`${URL_BASE}/${recordId}?returnFieldsByFieldId=true`, {
    method: 'PATCH',
    body: JSON.stringify({ fields, typecast: true }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json?.error?.message || json?.error || `Airtable error ${res.status}`)
  return json
}

/** The previous values of exactly these fields, null where empty (for undo). */
export function previousValues(record, fieldIds) {
  return Object.fromEntries(fieldIds.map(id => [id, record.fields[id] ?? null]))
}

export function timeAgo(iso, now = Date.now()) {
  if (!iso) return ''
  const mins = Math.floor((now - new Date(iso).getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}
