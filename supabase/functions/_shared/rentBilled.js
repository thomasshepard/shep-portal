// Has this lease's rent for this due date already gone out?
//
// A Run Key starts with what billed it: the lease itself, or a Rent Schedule
// row. Switching a lease from one to the other, or replacing or editing a row,
// can bill a month again under a key that looks new. So this compares the
// lease, the due date and the amounts instead. Pure: no network.
import { clampDay, fmtUsd, toCents, ymd } from './rentMath.js'

const arr = v => (Array.isArray(v) ? v : [])
const sourceOf = key => String(key || '').split(':')[0]

// The same due day one month earlier and later. Another rent date strictly
// between them is inside the same month of rent.
export function billingWindow(dueDate, dueDay) {
  const [y, m] = dueDate.split('-').map(Number)
  const shift = n => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1))
    const yy = d.getUTCFullYear()
    const mm = d.getUTCMonth() + 1
    return ymd(yy, mm, clampDay(yy, mm, dueDay))
  }
  return { from: shift(-1), to: shift(1) }
}

// Was this Run Key made by another of the lease's current billing rows?
export function isOtherShare(row, key) {
  const source = sourceOf(key)
  return source !== sourceOf(row.runKey) && row.shares.some(s => s.id === source)
}

// `row` is a preview row. It carries leaseCents (the lease's whole monthly rent)
// and shares: what each way of billing this lease is set to bill now, this row
// included, as { id, dueDate, payerId, cents }.
//
//   billed    everything due that day is already out. Nothing to send.
//   problem   sending would bill the same rent again. Blocked, and it says why.
//   warnings  { key, text }. May be the same rent, and only a person can tell.
//             Sent only if the admin saw that exact warning.
export function checkAlreadyBilled(row, invoices, ownId = null) {
  const { from, to } = billingWindow(row.dueDate, row.dueDay)
  const out = { billed: false, problem: null, warnings: [] }
  const share = id => row.shares.find(s => s.id === id)
  const sent = [] // rent already out for this very due date

  for (const inv of invoices) {
    const f = inv.fields
    const due = f['Due Date']
    if (inv.id === ownId || !arr(f['Lease Agreements']).includes(row.leaseId)) continue
    if (f.Status === 'void' || f.Kind === 'Late fee' || f.Kind === 'Other') continue
    if (!due || due <= from || due >= to) continue

    const key = f['Run Key'] || ''
    const isSent = !(f.Status === 'draft' && !f['Stripe Invoice ID'])
    if (key && key === row.runKey) {
      if (isSent) out.billed = true
      continue
    }
    const cents = toCents(f['Amount Due'])
    const source = sourceOf(key)
    const other = isOtherShare(row, key)
    const amount = cents ? ` for ${fmtUsd(cents)}` : ''
    // The key changes when the invoice does, so an old OK never covers a new send.
    const warn = text => out.warnings.push({
      key: [inv.id, isSent ? 'sent' : 'draft', due, cents, f['Failure Reason'] || ''].join('|'), text,
    })

    if (!isSent) {
      if (!other || share(source).cents !== cents) {
        warn(`A send of rent due ${due}${amount} on this lease is running or stopped partway. Check Stripe for it before you send this one.`)
      }
    } else if (f.Kind === 'Move-in') {
      warn(`A move-in invoice due ${due}${amount} already went out on this lease. Check that it didn't include this rent.`)
    } else if (!cents || !(f.Kind === 'Rent' || (!f.Kind && key))) {
      warn(`An invoice due ${due}${amount} on this lease has no ${cents ? 'Kind' : 'amount'}, so I can't tell whether it was this rent. Check it, or fill that in on its Airtable row.`)
    } else if (due === row.dueDate) {
      sent.push({ source, cents, payerId: arr(f.Tenant)[0] })
    } else if (!other || share(source).cents !== cents) {
      warn(`Rent due ${due}${amount} already went out on this lease. Check that this isn't the same month's rent.`)
    }
  }

  if (out.billed || !sent.length) return out
  const already = sent.reduce((s, i) => s + i.cents, 0)
  // Sent from a row that has since been replaced, to the same payer for the same amount.
  const isRepeat = s => s.payerId && sent.some(i => !share(i.source) && i.payerId === s.payerId && i.cents === s.cents)
  // What belongs on this date: the month's rent, less the shares due on other days.
  const isSentHere = s => sent.some(i => i.source === s.id)
  const expected = row.leaseCents - row.shares
    .filter(s => s.dueDate !== row.dueDate && !isSentHere(s))
    .reduce((s, x) => s + x.cents, 0)
  const waiting = row.shares
    .filter(s => s.dueDate === row.dueDate && !isSentHere(s) && !isRepeat(s))
    .reduce((s, x) => s + x.cents, 0)

  if (already >= expected) {
    out.billed = true
  } else if (isRepeat(row)) {
    out.problem = `This payer already got an invoice for ${fmtUsd(row.cents)} for the rent due ${row.dueDate}.`
  } else if (already + row.cents > expected) {
    out.problem = `${fmtUsd(already)} of the rent due ${row.dueDate} already went out on this lease. ` +
      `Sending this too would bill more than the ${fmtUsd(expected)} due that day. Void the earlier invoice first, or bill the rest by hand.`
  } else if (already + waiting !== expected) {
    out.warnings.push({
      key: ['sum', row.dueDate, already, waiting, expected].join('|'),
      text: `${fmtUsd(already)} of the rent due ${row.dueDate} already went out and ${fmtUsd(waiting)} is waiting, but ${fmtUsd(expected)} is due that day. Check who still owes what.`,
    })
  }
  return out
}
