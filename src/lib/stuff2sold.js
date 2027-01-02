// Stuff2Sold — consignment selling (Thomas lists neighbors' items on
// Marketplace, keeps a cut, pays the owner). Data lives in its own Airtable
// base. The operator page reads and writes it through airtable-proxy (admin
// only, see BASE_RULES there). Consignors never touch Airtable: their page
// calls the stuff2sold-consignor edge function, which only returns their rows.
//
// Reads and writes by field ID (returnFieldsByFieldId=true), like jobSearch.js.

import { airtableFetch } from './airtable.js'
import { supabase } from './supabase'
import {
  TABLES, ITEM, CONSIGNOR, PAYOUT, REQUEST, num, arr, createApi,
} from './stuff2soldBase.js'
import { createPayoutRecorder } from './stuff2soldPayout.js'

export * from './stuff2soldBase.js'

const api = createApi(airtableFetch)
const { fetchAll, patch } = api

/** Everything the operator page shows, in one load. */
export async function fetchOperatorData() {
  const [items, consignors, payouts, requests] = await Promise.all([
    fetchAll(TABLES.ITEMS, Object.values(ITEM)),
    fetchAll(TABLES.CONSIGNORS, Object.values(CONSIGNOR)),
    fetchAll(TABLES.PAYOUTS, Object.values(PAYOUT)),
    fetchAll(TABLES.PRICE_REQUESTS, Object.values(REQUEST)),
  ])
  return { items, consignors, payouts, requests }
}

/** Mark an item sold. Cut, owner payout and payout due are Airtable formulas. */
export function markItemSold(itemId, { price, date }) {
  return patch(TABLES.ITEMS, itemId, {
    [ITEM.STATUS]: 'Sold',
    [ITEM.SOLD_PRICE]: price,
    [ITEM.SOLD_DATE]: date,
  })
}

/** Record a payout he already made, or finish one that stopped partway. */
export const { recordPayout, finishPayout } = createPayoutRecorder(api)

export function updateConsignorPayout(consignorId, { method, handle }) {
  return patch(TABLES.CONSIGNORS, consignorId, {
    [CONSIGNOR.METHOD]: method || null,
    [CONSIGNOR.HANDLE]: (handle ?? '').trim(),
  })
}

/** Accept: set the item's Asking price to the requested price, then mark the request. */
export async function acceptPriceRequest(request) {
  const itemId = arr(request.fields[REQUEST.ITEM])[0]
  const price = num(request.fields[REQUEST.PRICE])
  if (!itemId || price == null) throw new Error('This request has no item or price')
  await patch(TABLES.ITEMS, itemId, { [ITEM.ASKING]: price })
  return patch(TABLES.PRICE_REQUESTS, request.id, { [REQUEST.STATUS]: 'Accepted' })
}

export function declinePriceRequest(request) {
  return patch(TABLES.PRICE_REQUESTS, request.id, { [REQUEST.STATUS]: 'Declined' })
}

// ── Consignor side (edge function only) ─────────────────────────────────────

async function callConsignor(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke('stuff2sold-consignor', { body: { action, ...payload } })
  if (error) {
    let message = error.message || 'Request failed'
    try {
      const body = await error.context?.json?.()
      if (body?.error) message = body.error
    } catch {
      // keep error.message
    }
    throw new Error(message)
  }
  return data
}

export const fetchMyItems = () => callConsignor('me')
export const sendPriceRequest = ({ itemId, direction, price, note }) =>
  callConsignor('request_price', { itemId, direction, price, note })
