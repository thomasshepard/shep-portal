// Who gets paid at step 4 of the Bitcoin page. Everything that depends on the person
// picked (name, address, table, field IDs, labels) comes from one key, so the page can't
// show one person's name beside another's address.
//
// This repo is public: never put a wallet address in this file or its tests.

export const PAYEES = {
  angel: {
    key: 'angel',
    name: 'Angel',
    type: 'lca',
    dot: 'bg-purple-400',
    tableId: 'tbluM8P9tWryBX6j0',
    fields: {
      date:            'fldSQiIxsV4eQkyLA',
      btc:             'fld4zepe4IUDVJ1MX',
      price:           'fldA4GL2xtlnAU2Cq',
      feeSats:         'fld2lVMPRcKuOiqyP',
      feeUSDManual:    'fldvqT5vrHvExT3tE',
      conversionRate:  'fld9ud39HeLKVk3lo',
      conversionPesos: 'fld2I52I901Pl6JcQ',
      note:            'fldrhYR2fX5tYur2y',
    },
  },
  janine: {
    key: 'janine',
    name: 'Janine',
    type: 'lcj',
    dot: 'bg-green-400',
    tableId: 'tblz9xROlto0R2xCz',
    // No note field in this table.
    fields: {
      date:            'fldezoIxNO07cStc6',
      btc:             'fldgucypKQpoieHU2',
      price:           'fld4Ql8993mh046pG',
      feeSats:         'fldzNLiszLvOJMUlR',
      feeUSDManual:    'fld2uk44yKHr6Iua7',
      conversionRate:  'fldzmqK9CBG8gi0y1',
      conversionPesos: 'fldGRkvgWyROiktEn',
    },
  },
}

export const PAYEE_KEYS = ['angel', 'janine']
export const DEFAULT_PAYEE = 'angel'

// Both tables use the same field names. Amount (USD) and Fee in USD are formulas: never write them.
export const TRANSFER_READ = {
  date:         'Date',
  btc:          'BTC',
  price:        'BTC Price in USD',
  feeSats:      'Fee',
  feeUSDManual: 'Fee in USD - manual',
  convRate:     'Conversion Rate',
  note:         'Note',
}

// Airtable table in the Bitcoin Transactions base (admin only): one row per person.
export const ADDRESS_TABLE = 'Pay Addresses'
export const ADDRESS_READ = { person: 'Person', address: 'Address' }

export const payeeByType = (type) => PAYEE_KEYS.map((k) => PAYEES[k]).find((p) => p.type === type) || null

const num = (v) => (typeof v === 'number' ? v : parseFloat(v) || 0)
const str = (v) => (v == null ? '' : String(v))

// ── Addresses ────────────────────────────────────────────────────────────────

// Shape only, to catch a partial paste or a stray word. Not a checksum.
export function looksLikeBitcoinAddress(s) {
  return /^bc1q([02-9ac-hj-np-z]{38}|[02-9ac-hj-np-z]{58})$/.test(s)
    || /^bc1p[02-9ac-hj-np-z]{58}$/.test(s)
    || /^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(s)
}

// Airtable answers a missing table with a "not found" error; that means nothing is saved yet.
const isMissingTable = (error) => /model was not found|could not find table|not_found/i.test(str(error))

/** The address for one person, or the reason there isn't one to copy.
 *  builtIn: { [key]: address } known to the page. saved: null while loading, else
 *  { data, error } from reading ADDRESS_TABLE. */
export function payeeAddress(key, builtIn = {}, saved = null) {
  const { name } = PAYEES[key]
  const none = (message) => ({ address: '', message })
  if (builtIn[key]) return { address: builtIn[key], message: '' }
  if (!saved) return none(`Loading ${name}'s address…`)
  if (saved.error && !isMissingTable(saved.error)) return none(`Couldn't read ${name}'s address. Reload the page to try again.`)

  const found = new Set(
    (saved.data || [])
      .filter((r) => str(r.fields?.[ADDRESS_READ.person]).trim().toLowerCase() === key)
      .map((r) => str(r.fields?.[ADDRESS_READ.address]).trim())
      .filter(Boolean),
  )
  if (found.size === 0) return none(`No address saved for ${name}`)
  if (found.size > 1) return none(`${name} has more than one address saved. Keep only the right one.`)
  const [address] = found
  if (!looksLikeBitcoinAddress(address)) return none(`The address saved for ${name} doesn't look like a Bitcoin address`)
  const other = PAYEE_KEYS.find((k) => k !== key && builtIn[k] === address)
  if (other) return none(`The address saved for ${name} is ${PAYEES[other].name}'s`)
  return { address, message: '' }
}

/** Everything step 4 shows for the person picked.
 *  lastCopied: key of the person whose address was last copied on this page. */
export function payeeView(key, { builtIn, saved, lastCopied = null } = {}) {
  const { name } = PAYEES[key]
  const { address, message } = payeeAddress(key, builtIn, saved)
  return {
    key,
    name,
    address,
    message,
    canCopy: !!address,
    hasNote: !!PAYEES[key].fields.note,
    title: `LCWallet1 → ${name}`,
    subtitle: `Record BTC transfer to ${name}'s external wallet`,
    walletLabel: `${name}'s wallet`,
    copyLabel: `Copy ${name}'s address`,
    copiedLabel: `Copied ${name}'s address`,
    saveLabel: `Save LC → ${name} record`,
    savedToast: `LC → ${name} recorded`,
    clipboardWarning: lastCopied && lastCopied !== key
      ? `The last address you copied here was ${PAYEES[lastCopied].name}'s, not ${name}'s.`
      : '',
  }
}

// ── Saving ───────────────────────────────────────────────────────────────────

/** Table and fields for a new step 4 payment. */
export function newTransfer(key, form) {
  const { tableId, fields: F } = PAYEES[key]
  const btc = parseFloat(form.btc)
  const price = parseFloat(form.price)
  const rate = parseFloat(form.convRate)
  const usd = num(btc) * num(price)
  return {
    tableId,
    fields: {
      [F.date]:  form.date,
      [F.btc]:   btc,
      [F.price]: price,
      ...(form.feeSats && { [F.feeSats]: parseInt(form.feeSats, 10) }),
      ...(form.feeUSD && { [F.feeUSDManual]: parseFloat(form.feeUSD) }),
      ...(form.convRate && { [F.conversionRate]: rate }),
      ...(form.convRate && usd > 0 && { [F.conversionPesos]: usd * rate }),
      ...(F.note && form.note && { [F.note]: form.note }),
    },
  }
}

/** Form values for editing a saved payment. */
export function transferToForm(record) {
  const f = record.fields
  return {
    date:     str(f[TRANSFER_READ.date]),
    btc:      str(f[TRANSFER_READ.btc]),
    price:    str(f[TRANSFER_READ.price]),
    feeSats:  str(f[TRANSFER_READ.feeSats]),
    feeUSD:   str(f[TRANSFER_READ.feeUSDManual]),
    convRate: str(f[TRANSFER_READ.convRate]),
    note:     str(f[TRANSFER_READ.note]),
  }
}

/** Table and fields for an edited payment. A blank price stays blank instead of becoming $0. */
export function editedTransfer(key, form) {
  const { tableId, fields: F } = PAYEES[key]
  const price = parseFloat(form.price)
  return {
    tableId,
    fields: {
      [F.date]:  form.date,
      [F.btc]:   parseFloat(form.btc) || 0,
      [F.price]: Number.isFinite(price) ? price : null,
      ...(form.feeSats && { [F.feeSats]: parseInt(form.feeSats, 10) }),
      ...(form.feeUSD && { [F.feeUSDManual]: parseFloat(form.feeUSD) }),
      ...(form.convRate && { [F.conversionRate]: parseFloat(form.convRate) }),
      ...(F.note && { [F.note]: form.note || '' }),
    },
  }
}

// ── History ──────────────────────────────────────────────────────────────────

/** Latest payments to everyone, each labelled with its own person.
 *  records: { [key]: Airtable records, newest first } */
export function transferFeed(records, perPerson = 10) {
  return PAYEE_KEYS.flatMap((k) => (records[k] || []).slice(0, perPerson).map((r) => ({
    type:   PAYEES[k].type,
    label:  `LC → ${PAYEES[k].name}`,
    id:     r.id,
    date:   str(r.fields[TRANSFER_READ.date]),
    btc:    num(r.fields[TRANSFER_READ.btc]),
    note:   str(r.fields[TRANSFER_READ.note]),
    fields: r.fields,
  })))
}

export function transferStats(records) {
  const people = PAYEE_KEYS.map((k) => ({
    key:   k,
    name:  PAYEES[k].name,
    btc:   (records[k] || []).reduce((s, r) => s + num(r.fields[TRANSFER_READ.btc]), 0),
    count: (records[k] || []).length,
  }))
  const last = PAYEE_KEYS
    .flatMap((k) => (records[k] || []).map((r) => ({
      name: PAYEES[k].name,
      date: str(r.fields[TRANSFER_READ.date]),
      btc:  num(r.fields[TRANSFER_READ.btc]),
    })))
    .sort((a, b) => b.date.localeCompare(a.date))[0] || null
  return { people, last, total: people.reduce((s, p) => s + p.btc, 0) }
}
