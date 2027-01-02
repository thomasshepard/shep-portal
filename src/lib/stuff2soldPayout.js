// Recording a payout Thomas already made to a seller. Nothing here sends money.
//
// A payout saves in two steps: one Payouts row linked to its items, then those
// items set to "Paid out". The row comes first, so from that moment the items are
// linked and can't be paid again. If the second step fails, the items show as an
// unfinished payout, and finishing only changes their status.
//
// No package imports, so tests/stuff2soldPayout.test.mjs runs on plain Node.

import {
  TABLES, ITEM, PAYOUT, PAYOUT_METHODS, OWN_CONSIGNOR_ID, str, num, arr, money, itemTitle,
} from './stuff2soldBase.js'
import { parseDollars, dateProblem } from './stuff2soldSale.js'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const CHECK_FIELDS = [ITEM.STATUS, ITEM.OWNER, ITEM.OWNER_PAYOUT, ITEM.PAYOUTS]

const cents = (v) => Math.round((num(v) || 0) * 100)
const payoutIds = (item) => arr(item.fields[ITEM.PAYOUTS])
const ownerId = (item) => arr(item.fields[ITEM.OWNER])[0] || ''
const status = (item) => str(item.fields[ITEM.STATUS])

/** One of the operator's own things, so nobody is owed for it. */
export const isOwn = (item) => ownerId(item) === OWN_CONSIGNOR_ID

/** Sold for a seller and not in any payout yet. */
export const isOwed = (item) => status(item) === 'Sold' && !isOwn(item) && payoutIds(item).length === 0

export const payoutTotal = (items) => items.reduce((sum, i) => sum + cents(i.fields[ITEM.OWNER_PAYOUT]), 0) / 100

/** Payouts that are recorded while some of their items still say "Sold". */
export function unfinishedPayouts(items, payouts) {
  const groups = new Map()
  for (const item of items) {
    if (status(item) !== 'Sold' || !payoutIds(item).length) continue
    const id = payoutIds(item)[0]
    if (!groups.has(id)) groups.set(id, { id, payout: payouts.find(p => p.id === id), items: [] })
    groups.get(id).items.push(item)
  }
  return [...groups.values()]
}

/** Check the form. Returns { ok, amount, date, method, note } or { ok: false, error }. */
export function validatePayout({ items = [], amount, date, method, note } = {}, now = new Date()) {
  const no = (error) => ({ ok: false, error })
  if (!items.length) return no('Tick at least one item')
  const n = parseDollars(amount)
  if (n == null) return no('Enter the amount you paid as a number')
  if (n <= 0) return no('The amount must be more than $0')
  if (n > 100000) return no('The amount must be $100,000 or less')
  const badDate = dateProblem(date, 'payment', now)
  if (badDate) return no(badDate)
  if (!PAYOUT_METHODS.includes(method)) return no('Pick how you paid')
  return { ok: true, amount: n, date: String(date), method, note: String(note ?? '').trim() }
}

/** "Name Dec 23", the way the rows already in Airtable are named. */
export function payoutTitle(name, date) {
  const [, month, day] = String(date).split('-').map(Number)
  return `${name || 'Payout'} ${MONTHS[month - 1]} ${day}`
}

/** Why this item can't go in the payout, judged on a fresh copy, or ''. */
function itemProblem(fresh, planned, owner) {
  if (!fresh) return 'is no longer in Airtable'
  if (payoutIds(fresh).length) return 'is already in a payout'
  if (status(fresh) !== 'Sold') return `is now marked ${status(fresh) || 'Intake'}`
  if (ownerId(fresh) !== owner) return 'now has a different owner'
  if (num(fresh.fields[ITEM.OWNER_PAYOUT]) == null) return 'has no sale price'
  if (cents(fresh.fields[ITEM.OWNER_PAYOUT]) !== cents(planned.payout)) {
    return `now pays ${money(fresh.fields[ITEM.OWNER_PAYOUT])}, not ${money(planned.payout)}`
  }
  return ''
}

/**
 * recordPayout({ ownerId, ownerName, items: [{ id, payout }], amount, date, method, note })
 * finishPayout(payoutId)
 *
 * Both resolve to { status, ... } and never reject:
 *   done       everything saved
 *   blocked    nothing saved, `problems` says which items changed
 *   not_saved  nothing saved, `error` says why
 *   unknown    the connection dropped, so the payout may or may not have saved
 *   partial    payout saved, the items in `left` still say Sold
 *   unsure     payout saved, couldn't check the items afterwards
 *   busy       a different payout is still saving
 */
export function createPayoutRecorder(api) {
  const readItems = async () => new Map((await api.fetchAll(TABLES.ITEMS, CHECK_FIELDS)).map(i => [i.id, i]))

  async function markPaidOut(payoutId, ids) {
    let error = ''
    try {
      await api.patchMany(TABLES.ITEMS, ids, { [ITEM.STATUS]: 'Paid out' })
    } catch (e) {
      error = e.message
    }
    // Report what Airtable holds now, not what the writes should have done.
    let fresh
    try {
      fresh = await readItems()
    } catch {
      return error
        ? { status: 'unsure', payoutId, ids, error }
        : { status: 'done', payoutId, ids, left: [], twice: [] }
    }
    const left = ids.filter(id => !fresh.has(id) || status(fresh.get(id)) !== 'Paid out')
    const twice = ids.filter(id => fresh.has(id) && payoutIds(fresh.get(id)).length > 1)
    return { status: left.length ? 'partial' : 'done', payoutId, ids, left, twice, error }
  }

  async function record(plan) {
    const ids = plan.items.map(i => i.id)
    let fresh
    try {
      fresh = await readItems()
    } catch (e) {
      return { status: 'not_saved', error: e.message }
    }
    const problems = plan.items
      .map(i => ({ id: i.id, reason: itemProblem(fresh.get(i.id), i, plan.ownerId) }))
      .filter(p => p.reason)
    if (problems.length) return { status: 'blocked', problems }

    let payoutId
    try {
      const row = await api.create(TABLES.PAYOUTS, {
        [PAYOUT.TITLE]: payoutTitle(plan.ownerName, plan.date),
        [PAYOUT.OWNER]: [plan.ownerId],
        [PAYOUT.ITEMS]: ids,
        [PAYOUT.AMOUNT]: plan.amount,
        [PAYOUT.PAID_DATE]: plan.date,
        [PAYOUT.METHOD]: plan.method,
        ...(plan.note ? { [PAYOUT.NOTES]: plan.note } : {}),
      })
      payoutId = row.id
    } catch (e) {
      // The row can save and only the answer get lost. The items had no payout a
      // moment ago, so if they all share one now, that row is this payout.
      try {
        fresh = await readItems()
      } catch {
        return { status: 'unknown', error: e.message }
      }
      const found = new Set(ids.map(id => (fresh.has(id) ? payoutIds(fresh.get(id))[0] : undefined)))
      payoutId = found.size === 1 ? [...found][0] : undefined
      if (!payoutId) return { status: 'not_saved', error: e.message }
    }
    return markPaidOut(payoutId, ids)
  }

  async function finish(payoutId) {
    let fresh
    try {
      fresh = await readItems()
    } catch (e) {
      return { status: 'not_saved', error: e.message }
    }
    const ids = [...fresh.values()].filter(i => status(i) === 'Sold' && payoutIds(i).includes(payoutId)).map(i => i.id)
    if (!ids.length) return { status: 'done', payoutId, ids, left: [], twice: [] }
    return markPaidOut(payoutId, ids)
  }

  // One save at a time. A second tap on the same button joins the first save.
  let running = null
  function once(kind, fn, arg) {
    const key = JSON.stringify([kind, arg])
    if (running) return running.key === key ? running.promise : Promise.resolve({ status: 'busy' })
    const promise = fn(arg).finally(() => { running = null })
    running = { key, promise }
    return promise
  }

  return {
    recordPayout: (plan) => once('record', record, plan),
    finishPayout: (payoutId) => once('finish', finish, payoutId),
  }
}

const count = (n) => `${n} item${n === 1 ? '' : 's'}`

/** What to tell him after a save: { tone: 'good' | 'bad', text, list }. `what` is like "$40 to Sam". */
export function payoutNotice(result, { what, items }) {
  const title = (id) => {
    const item = items.find(i => i.id === id)
    return item ? itemTitle(item.fields) : 'An item'
  }
  const because = result.error ? ` (${result.error})` : ''
  const twice = (result.twice || []).map(id => `${title(id)} is linked to more than one payout. Check it in Airtable.`)

  switch (result.status) {
    case 'done':
      if (!result.ids.length) return { tone: 'good', text: 'Nothing left to finish. Every item in that payout is already marked.', list: [] }
      return { tone: twice.length ? 'bad' : 'good', text: `Payout recorded: ${what}. ${count(result.ids.length)} marked Paid out.`, list: twice }
    case 'blocked':
      return {
        tone: 'bad',
        text: 'Nothing was saved, because Airtable changed since this page loaded. Check the list and save again.',
        list: result.problems.map(p => `${title(p.id)} ${p.reason}.`),
      }
    case 'not_saved':
      return { tone: 'bad', text: `Nothing was saved${because}. You can try again.`, list: [] }
    case 'unknown':
      return {
        tone: 'bad',
        text: `The connection dropped${because}, so this page can't tell whether the payout saved. Tap Refresh before you try again. If it saved, you'll see a Finish button here instead.`,
        list: [],
      }
    case 'partial':
      return {
        tone: 'bad',
        text: `The payout is saved: ${what}. ${result.ids.length - result.left.length} of ${count(result.ids.length)} marked Paid out${because}. Tap Finish below for the rest. Don't record this payout again.`,
        list: [...result.left.map(id => `${title(id)} is not marked Paid out yet.`), ...twice],
      }
    case 'unsure':
      return {
        tone: 'bad',
        text: `The payout is saved: ${what}. The connection dropped${because}, so this page can't tell which items were marked Paid out. Tap Refresh, then Finish if it shows. Don't record this payout again.`,
        list: [],
      }
    default:
      return { tone: 'bad', text: 'Another payout is still saving. Wait a moment, then try again.', list: [] }
  }
}
