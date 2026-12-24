// Progress page: Airtable reads and writes. Everything goes through the
// airtable-proxy function by field ID, and only admins get here.
// Rules for what counts live in progressMath.js.
import { airtableFetch, PM_BASE_ID, DOCS_BASE_ID } from './airtable.js'
import { JOB_SEARCH_BASE_ID, JOB_POSTINGS_TABLE, FIELDS as JOB } from './jobSearch.js'
import { centralDay, centralToday, shiftDate } from './centralDate.js'
import { CALL_KIND, callKey } from './progressMath.js'

const TASKS_BASE_ID = 'appYVLCn1NVLevdry'
const FSBO_BASE_ID = 'appNhRIZ8jYPp1Cpr'
const HAPPY_CUTS_BASE_ID = 'appZOi48qf8SzyOml'
const STUFF2SOLD_BASE_ID = 'appWI1eTJsaNLu5EY'

const LOG_TABLE = 'tblFVuPmkRhSHaz3p'
const STEPS_TABLE = 'tbl8MmmWebcHQfwj3'
const GOALS_TABLE = 'tblMe9Ym0G1UKJuag'

const LOG = {
  KEY: 'fldcFiKmJNqFi9RYL', DATE: 'fldPUs5EJ7mf2tKBl', GOAL: 'fldijgfJSjqwQXekh', KIND: 'fldERfhwuFuW4XIWG',
  CHANNEL: 'fld8Ku82HJ5NtWR0n', COUNT: 'fldZJe8msviBLcOBT', WHO: 'fldOYhxGamwyZAODM', SOURCE: 'fld2YJojgOQTrDOu2',
}
const STEP = {
  TEXT: 'fldTn8Dfrq9jpRXfi', GOAL: 'fld5RHL8Qk3E10nlP', WHY: 'fldnpg7Akt4SU43b7', WHEN: 'fldB3pEZEpuslVMV5',
  STATUS: 'fldL7qFutT6HAOMym', DONE_AT: 'fldVYdiBzYgshejjZ', CREATED_BY: 'fldecVMXoBJVzr9gq',
}
const GOAL = { MEASURE: 'fldXh8TpEzh67hZey', TARGET: 'fldXhzEFz8es0jXwu', PER: 'fldnSPQ6FFhsdpQaQ', DUE: 'fldhaYlsvj2x2KHUU' }

const TOUR = { WHEN: 'fldszCK9zEc9150Tp', STATUS: 'fldXPXu5qVwryHBtG' }
const LEASE = {
  START: 'fldsRSlggXcKfDaNQ', END: 'fldUsAyB9gHaJs2OV', STATUS: 'fldv2W0TzdzTQzk8l', RENT: 'fld9xGOLV3FsXrcPe', UNIT: 'fldve9AoTrd4KjNP7',
}
const UNIT = { NAME: 'fldoy7UvmfaWMmMSk', ASKING: 'fldLI7TR6fVbijWct' }
const INVOICE = { STATUS: 'fldW5SacGt9x4mUrR', AMOUNT: 'fldx3D490VFEBBpNJ', PAID: 'fldnV7jVqdzXicmiJ', KIND: 'fldZXTTcXtJwSmpLz' }
const PROJECT = { PRICE: 'fld3yYhAe1SaTShhT', DATE: 'fldVOXBQuqUrZrLmh', STATUS: 'fldrujp8KU3hpmD8D' }
const MOW = { AMOUNT: 'fldJoKhtQX4MujAOi', PAID: 'fldjNgGcQZnIQJqxo' }
const ITEM = { SOLD: 'flddc1KDwHKfQVKMs', CUT: 'fldPg8XIjRSDQCbEN' }
const RUN_DATE = 'fldCR5lal8j1DkBvU'
// The only four fields this page may ask for. The table also holds transcripts,
// summaries and people, which can carry card and account details. Never add them.
const CALL = { TITLE: 'fld2DPbaC6Utt6pby', AT: 'fldAUSnX3CSLj2kB1', MINUTES: 'fldkoRzQ3HIr3pvgT', STATUS: 'fldcuusWig1Vc6V3H' }

// Houses in service. The units table also holds sold units, a home and a blank row,
// so this is a fixed list. Add a unit's record ID here when a house is bought.
export const HOUSE_IDS = [
  'recaVK0XUe7qda8Qn', 'recPIXaAFGzuN9m2v', 'recdxqc8iqAtYc6xh', 'recrEYMn1pfSjUgpX',
  'recYflRThVOWBAv08', 'recoaNMoLMeusDc5z', 'recC2AUSMxl2mIZVc',
]

const str = (v) => (v == null || typeof v === 'object' ? '' : String(v))
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const arr = (v) => (Array.isArray(v) ? v : [])

const url = (baseId, table) => `https://api.airtable.com/v0/${baseId}/${table}`

async function request(address, options) {
  const res = await airtableFetch(address, options)
  const json = await res.json().catch(() => null)
  if (!res.ok || !json) throw new Error(json?.error?.message || `Airtable error ${res.status}`)
  return json
}

async function list(baseId, table, fields, formula) {
  const params = new URLSearchParams({ returnFieldsByFieldId: 'true' })
  if (formula) params.set('filterByFormula', formula)
  for (const id of fields) params.append('fields[]', id)
  const records = []
  do {
    const json = await request(`${url(baseId, table)}?${params}`)
    // Without this check a malformed answer would read as "nothing on record".
    if (!Array.isArray(json.records)) throw new Error('Unexpected answer from Airtable')
    records.push(...json.records)
    if (json.offset) params.set('offset', json.offset)
    else params.delete('offset')
  } while (params.has('offset'))
  return records
}

const toLogRow = (r) => ({
  id: r.id,
  key: str(r.fields[LOG.KEY]),
  date: str(r.fields[LOG.DATE]),
  goal: str(r.fields[LOG.GOAL]),
  kind: str(r.fields[LOG.KIND]),
  channel: str(r.fields[LOG.CHANNEL]),
  count: num(r.fields[LOG.COUNT]),
  who: str(r.fields[LOG.WHO]),
  source: str(r.fields[LOG.SOURCE]),
})

const toStep = (r) => ({
  id: r.id,
  created: str(r.createdTime),
  text: str(r.fields[STEP.TEXT]),
  goal: str(r.fields[STEP.GOAL]),
  why: str(r.fields[STEP.WHY]),
  when: str(r.fields[STEP.WHEN]),
  status: str(r.fields[STEP.STATUS]),
  doneAt: str(r.fields[STEP.DONE_AT]),
})

const since = (days) => shiftDate(centralToday(), -days)

/** One reader per source, so a failure in one leaves the others alone. */
export const SOURCES = {
  steps: async () => (await list(TASKS_BASE_ID, STEPS_TABLE, Object.values(STEP),
    `OR({${STEP.STATUS}}="Open", {${STEP.STATUS}}="Suggested", IS_AFTER({${STEP.DONE_AT}}, "${since(3)}"))`)).map(toStep),

  log: async () => (await list(TASKS_BASE_ID, LOG_TABLE, Object.values(LOG))).map(toLogRow),

  targets: async () => (await list(TASKS_BASE_ID, GOALS_TABLE, Object.values(GOAL))).map((r) => ({
    id: r.id, measure: str(r.fields[GOAL.MEASURE]), target: r.fields[GOAL.TARGET], per: str(r.fields[GOAL.PER]), due: str(r.fields[GOAL.DUE]),
  })).filter((g) => g.measure),

  // The three names behind the venture buttons live in Airtable, not in this public repo.
  partners: async () => {
    const { tables } = await request(`https://api.airtable.com/v0/meta/bases/${TASKS_BASE_ID}/tables`)
    const who = arr(tables).find((t) => t.id === LOG_TABLE)?.fields?.find((f) => f.id === LOG.WHO)
    const names = arr(who?.options?.choices).map((c) => str(c.name)).filter(Boolean)
    if (!names.length) throw new Error('No names found')
    return names
  },

  // Dates only. Nothing about the renter is asked for.
  tours: async () => (await list(PM_BASE_ID, 'tblcUBwyCHhyYzUEC', Object.values(TOUR), `IS_AFTER({${TOUR.WHEN}}, "${since(180)}")`))
    .filter((r) => ['Scheduled', 'Showed'].includes(str(r.fields[TOUR.STATUS])))
    .map((r) => centralDay(r.fields[TOUR.WHEN])).filter(Boolean),

  runs: async () => (await list(FSBO_BASE_ID, 'tbleqCrS8Agjmv7pe', [RUN_DATE], `NOT({${RUN_DATE}}=BLANK())`))
    .map((r) => str(r.fields[RUN_DATE])).filter(Boolean),

  applications: async () => (await list(JOB_SEARCH_BASE_ID, JOB_POSTINGS_TABLE, [JOB.APPLIED_ON],
    `AND({${JOB.PROFILE}}="Thomas", NOT({${JOB.APPLIED_ON}}=BLANK()))`)).map((r) => str(r.fields[JOB.APPLIED_ON])).filter(Boolean),

  letters: async () => (await list(JOB_SEARCH_BASE_ID, JOB_POSTINGS_TABLE, [JOB.STAGE],
    `AND({${JOB.PROFILE}}="Thomas", {${JOB.STAGE}}="Letter ready")`)).length,

  leases: async () => (await list(PM_BASE_ID, 'tblr00YD7yxgirqtN', Object.values(LEASE))).map((r) => ({
    start: str(r.fields[LEASE.START]), end: str(r.fields[LEASE.END]), status: str(r.fields[LEASE.STATUS]),
    rent: num(r.fields[LEASE.RENT]), houses: arr(r.fields[LEASE.UNIT]),
  })),

  houses: async () => (await list(PM_BASE_ID, 'tbl2tk7EjtR2k65WR', Object.values(UNIT),
    `OR(${HOUSE_IDS.map((id) => `RECORD_ID()="${id}"`).join(',')})`)).map((r) => ({
    id: r.id, name: str(r.fields[UNIT.NAME]), asking: num(r.fields[UNIT.ASKING]),
  })),

  // Rent and late fees only. Move-in invoices can hold a deposit, so they stay out.
  rent: async () => (await list(PM_BASE_ID, 'tblvBW1tHvXrjL6Go', Object.values(INVOICE), `AND({${INVOICE.STATUS}}="paid", NOT({${INVOICE.PAID}}=BLANK()))`))
    .filter((r) => ['Rent', 'Late fee'].includes(str(r.fields[INVOICE.KIND])))
    .map((r) => ({ date: centralDay(r.fields[INVOICE.PAID]), amount: num(r.fields[INVOICE.AMOUNT]) })),

  // Projects have no paid date, so the job date is used, or the created date without one.
  happyCuts: async () => {
    const [projects, mows] = await Promise.all([
      list(HAPPY_CUTS_BASE_ID, 'tblP7yDgETBBbgLpb', Object.values(PROJECT), `{${PROJECT.STATUS}}="Paid"`),
      list(HAPPY_CUTS_BASE_ID, 'tbli7OArESf2SHL10', Object.values(MOW), `NOT({${MOW.PAID}}=BLANK())`),
    ])
    return [
      ...projects.map((r) => ({ date: str(r.fields[PROJECT.DATE]) || centralDay(r.createdTime), amount: num(r.fields[PROJECT.PRICE]) })),
      ...mows.map((r) => ({ date: str(r.fields[MOW.PAID]), amount: num(r.fields[MOW.AMOUNT]) })),
    ]
  },

  stuff2sold: async () => (await list(STUFF2SOLD_BASE_ID, 'tbl64TlJvUQwhEm2A', Object.values(ITEM), `NOT({${ITEM.SOLD}}=BLANK())`))
    .map((r) => ({ date: str(r.fields[ITEM.SOLD]), amount: num(r.fields[ITEM.CUT]) })),

  calls: async () => (await list(DOCS_BASE_ID, 'tblrdz9zXHptZvrhE', Object.values(CALL), `IS_AFTER({${CALL.AT}}, "${since(30)}")`))
    .map((r) => ({
      recordedAt: str(r.fields[CALL.AT]), day: centralDay(r.fields[CALL.AT]), title: str(r.fields[CALL.TITLE]), minutes: num(r.fields[CALL.MINUTES]),
    })),
}

/** The sources behind the score, the streak and the weekly lines. The Dashboard card reads only these. */
export const CARD_SOURCES = ['steps', 'log', 'tours', 'runs', 'applications']
/** The sources that decide whether a goal moved on a day. */
export const MOVE_SOURCES = ['log', 'tours', 'runs', 'applications']
export const PAGE_SOURCES = Object.keys(SOURCES)

// ── Writes ──────────────────────────────────────────────────────────────────

async function create(table, fields) {
  const json = await request(url(TASKS_BASE_ID, table), {
    method: 'POST', body: JSON.stringify({ records: [{ fields }] }),
  })
  const saved = json.records?.[0]
  if (!saved?.id) throw new Error('Airtable did not confirm the save')
  return { id: saved.id, createdTime: saved.createdTime, fields }
}

async function patch(table, id, fields) {
  await request(`${url(TASKS_BASE_ID, table)}/${id}`, { method: 'PATCH', body: JSON.stringify({ fields }) })
}

/** One tap, one row. */
export async function addLogRow({ goal, kind, channel, who, date }) {
  const fields = {
    [LOG.KEY]: `tap:${new Date().toISOString()}:${kind}`,
    [LOG.DATE]: date, [LOG.GOAL]: goal, [LOG.KIND]: kind, [LOG.COUNT]: 1, [LOG.SOURCE]: 'tap',
    ...(channel ? { [LOG.CHANNEL]: channel } : {}),
    ...(who ? { [LOG.WHO]: who } : {}),
  }
  return toLogRow(await create(LOG_TABLE, fields))
}

export async function deleteLogRow(id) {
  await request(`${url(TASKS_BASE_ID, LOG_TABLE)}/${id}`, { method: 'DELETE' })
}

/** Sort a recorded call to a goal, or to 'none'. Only the Progress Log is written, never the recordings table. */
export async function addCallRow(call, goal) {
  return toLogRow(await create(LOG_TABLE, {
    [LOG.KEY]: callKey(call.recordedAt), [LOG.DATE]: call.day, [LOG.GOAL]: goal, [LOG.KIND]: CALL_KIND[goal],
    [LOG.CHANNEL]: 'call', [LOG.COUNT]: 1, [LOG.SOURCE]: 'tap',
  }))
}

export async function addStep({ goal, text, why, when }) {
  return toStep(await create(STEPS_TABLE, {
    [STEP.TEXT]: text, [STEP.GOAL]: goal, [STEP.STATUS]: 'Open', [STEP.CREATED_BY]: 'thomas',
    ...(why ? { [STEP.WHY]: why } : {}),
    ...(when ? { [STEP.WHEN]: when } : {}),
  }))
}

/** Move a step to Open, Done or Dropped. Returns the changed fields for local state. */
export async function setStepStatus(id, status) {
  const doneAt = status === 'Done' ? new Date().toISOString() : null
  await patch(STEPS_TABLE, id, { [STEP.STATUS]: status, [STEP.DONE_AT]: doneAt })
  return { status, doneAt: doneAt ?? '' }
}
