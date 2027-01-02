// Late rent reminder drafts. Runs the real planning code against a small stand-in
// for the saved reminders table, the way the Rent tab does.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { nudgeStage, isUnpaid, planNudges } from '../supabase/functions/_shared/rentNudges.js'

const rec = (id, fields) => ({ id, fields })
const KEY = 'recLeaseA:2027-01-20' // due on a Wednesday, so the fifth grace day is a Sunday

function world(mutate) {
  const w = {
    invoices: [rec('recInv1', {
      Kind: 'Rent', Status: 'open', 'Run Key': KEY, 'Due Date': '2027-01-20', 'Amount Due': 1100, 'Stripe Invoice ID': 'in_1',
      'Stripe Hosted URL': 'https://pay.example/x', 'Lease Agreements': ['recLeaseA'], Tenant: ['recT1'],
    })],
    leases: [rec('recLeaseA', { Property: ['recUnitA'], 'Tenant Management': ['recT1'], Status: 'Open' })],
    // Airtable returns percent fields as fractions: 10% comes back as 0.1.
    units: [rec('recUnitA', { Property: ['recPropA'], 'Grace Period Days': 5, 'Late Fee Amount': 75, 'Late Fee Cap Percent': 0.1 })],
    tenants: [
      rec('recT1', { Name: 'Avery Sample', Email: 'avery@example.com', 'Phone number': '555-0100', 'OK to Text': true }),
      rec('recT2', { Name: 'Blake Sample', Email: 'blake@example.com' }),
    ],
    properties: [rec('recPropA', { Address: '1 First St' })],
    schedule: [], optOuts: [], table: [],
  }
  mutate?.(w)
  return w
}
const inv = w => w.invoices[0].fields

// One visit to the Rent tab. Keeps the table's own rules: one row per key and
// stage, and an update only lands if the row is still at the status it expects.
function visit(w, today, seen = w.table) {
  const { create, update } = planNudges({ ...w, existing: structuredClone(seen), today })
  for (const c of create) {
    if (!w.table.some(n => n.run_key === c.run_key && n.stage === c.stage)) {
      w.table.push({ id: `n${w.table.length + 1}`, status: 'pending', edited_body: null, opened_at: null, ...c })
    }
  }
  for (const { id, from, patch } of update) {
    const n = w.table.find(x => x.id === id)
    if (n.status === from && !(patch.status === 'pending' && n.opened_at)) Object.assign(n, patch)
  }
  return waiting(w)
}
const waiting = w => w.table.filter(n => ['pending', 'approved'].includes(n.status))
const decide = (w, status, more = {}) => Object.assign(waiting(w)[0], { status, ...more })

describe('when a reminder is drafted', () => {
  test('nothing before day 3, friendly on days 3 and 4, firm from day 5', () => {
    assert.deepEqual(['2027-01-22', '2027-01-23', '2027-01-24', '2027-01-25', '2027-02-20'].map(d => nudgeStage('2027-01-20', d)),
      [null, 'friendly', 'friendly', 'firm', 'firm'])
  })

  test('day 3: friendly, with the amount and pay link, and no late fee', () => {
    const [n] = visit(world(), '2027-01-23')
    assert.match(n.body, /^Hi Avery, friendly reminder that rent of \$1,100\.00 for 1 First St was due Jan 20\./)
    assert.match(n.body, /https:\/\/pay\.example\/x/)
    assert.doesNotMatch(n.body, /late fee/i)
    assert.deepEqual([n.subject, n.email, n.phone], ['Rent reminder - 1 First St', 'avery@example.com', '555-0100'])
  })

  test('day 5: firm, naming the fee the unit sets', () => {
    const [n] = visit(world(w => { inv(w)['Due Date'] = '2027-01-21' }), '2027-01-26')
    assert.match(n.body, /grace period has ended, so the \$75\.00 late fee/)
    assert.equal(n.subject, 'Late rent notice - 1 First St')
  })

  test('the 10% cap is 10%, not 0.1%', () => {
    const [n] = visit(world(w => { inv(w)['Amount Due'] = 600 }), '2027-01-25')
    assert.match(n.body, /\$60\.00 late fee/)
  })

  test('grace still running on day 5: names the last day to pay on time', () => {
    // Seven grace days end on the 26th. Five that end on a Sunday run through Monday.
    const seven = world(w => { w.units[0].fields['Grace Period Days'] = 7 })
    assert.match(visit(seven, '2027-01-25')[0].body, /A \$75\.00 late fee applies under your lease if it is not received by Jan 26\./)
    // And the waiting draft catches up when the grace days run out.
    assert.match(visit(seven, '2027-01-27')[0].body, /grace period has ended/)
    assert.match(visit(world(), '2027-01-25')[0].body, /not received by Jan 25\./)
  })

  test('a payment plan row uses its own fee', () => {
    const w = world(x => { x.schedule.push(rec('recRow1', { 'Late Fee Override': 45 })); inv(x)['Rent Schedule'] = ['recRow1'] })
    assert.match(visit(w, '2027-01-25')[0].body, /\$45\.00 late fee/)
  })

  test('missing grace days, fee or cap: names no fee, and says so', () => {
    for (const field of ['Grace Period Days', 'Late Fee Amount', 'Late Fee Cap Percent']) {
      const [n] = visit(world(w => { delete w.units[0].fields[field] }), '2027-01-25')
      assert.doesNotMatch(n.body, /late fee/i, field)
      assert.match(n.warnings.join(), /names no late fee/, field)
    }
  })

  test('no email and a closed lease are flagged, and no phone without OK to Text', () => {
    const w = world(x => { Object.assign(x.tenants[0].fields, { Email: '', 'OK to Text': false }); x.leases[0].fields.Status = 'Closed' })
    const [n] = visit(w, '2027-01-23')
    assert.deepEqual(n.warnings, ['No email on the tenant record', 'This lease is closed'])
    assert.equal(n.phone, '')
  })
})

describe('paid', () => {
  test('paid before day 3: no reminder', () => {
    const w = world(x => { inv(x).Status = 'paid' })
    for (const d of ['2027-01-23', '2027-01-25', '2027-03-01']) assert.equal(visit(w, d).length, 0)
    assert.equal(w.table.length, 0)
  })

  test('paid while a draft waits, or after he approved it: it goes away for good', () => {
    for (const [status, after] of [['pending', 'cancelled'], ['approved', 'closed']]) {
      const w = world()
      visit(w, '2027-01-23')
      decide(w, status)
      inv(w).Status = 'paid'
      assert.equal(visit(w, '2027-01-24').length, 0)
      assert.equal(w.table[0].status, after)
    }
  })

  test('a bank payment on its way stops it, and a failed one brings it back', () => {
    const w = world()
    visit(w, '2027-01-25')
    inv(w).Status = 'processing'
    assert.equal(visit(w, '2027-01-26').length, 0)
    inv(w).Status = 'failed'
    assert.deepEqual(visit(w, '2027-01-29').map(n => [n.stage, n.status]), [['firm', 'pending']])
    assert.equal(w.table.length, 1)
  })

  test('still unpaid after it is marked Past Due: reminders go on', () => {
    for (const s of ['open', 'failed', 'Past Due', 'past_due']) assert.ok(isUnpaid(s), s)
    const w = world(x => { inv(x).Status = 'Past Due' })
    assert.equal(visit(w, '2027-01-25').length, 1)
  })

  test('void, refunded, disputed, uncollectible, unsent, late fees and invoices with no Run Key: nothing', () => {
    for (const change of [
      { Status: 'void' }, { Status: 'refunded' }, { Status: 'disputed' }, { Status: 'uncollectible' }, { Status: undefined },
      { Status: 'draft', 'Stripe Invoice ID': undefined }, { Status: 'draft' }, { Kind: 'Late fee' }, { Kind: 'Move-in' }, { 'Run Key': '' },
    ]) {
      assert.equal(visit(world(w => Object.assign(inv(w), change)), '2027-01-25').length, 0, JSON.stringify(change))
    }
  })

  test('two rows for one invoice: paid on either one settles it, and it gets one reminder', () => {
    const w = world(x => x.invoices.push(rec('recInv2', { ...inv(x) })))
    assert.equal(visit(w, '2027-01-23').length, 1)
    w.invoices[1].fields.Status = 'paid'
    assert.equal(visit(w, '2027-01-24').length, 0)
  })
})

describe('two tabs sent the same rent, so it has two Airtable rows', () => {
  const twin = more => world(w => w.invoices.push(rec('recInv2', { ...inv(w), ...more })))

  test('one row stayed a draft: the reminder still comes', () => {
    assert.equal(visit(twin({ Status: 'draft' }), '2027-01-23').length, 1)
  })

  test('the invoice is voided and only one row hears of it: no reminder', () => {
    assert.equal(visit(twin({ Status: 'void' }), '2027-01-23').length, 0)
  })
})

describe('part paid', () => {
  test('asks only for what is left, and the fee cap uses it too', () => {
    const w = world(x => { inv(x)['Amount Paid'] = 800 })
    assert.match(visit(w, '2027-01-23')[0].body, /\$300\.00 of it is still open/)
    const [firm] = visit(w, '2027-01-25')
    assert.match(firm.body, /rent of \$1,100\.00 .* and \$300\.00 of it still isn't showing as paid/)
    assert.match(firm.body, /\$30\.00 late fee/)
    assert.equal(firm.unpaid_cents, 30000)
  })

  test('part comes in while it waits: the draft is redone, and an approved one needs a new yes', () => {
    for (const status of ['pending', 'approved']) {
      const w = world()
      visit(w, '2027-01-23')
      decide(w, status, { edited_body: 'You owe $1,100' })
      inv(w)['Amount Paid'] = 800
      const [n] = visit(w, '2027-01-24')
      assert.deepEqual([n.status, n.unpaid_cents, n.edited_body], ['pending', 30000, null])
      assert.match(n.body, /\$300\.00/)
    }
  })

  test('part comes in after he opened the email: it is left alone, with one note', () => {
    const w = world()
    visit(w, '2027-01-23')
    decide(w, 'approved', { opened_at: '2027-01-23T15:00:00Z' })
    inv(w)['Amount Paid'] = 800
    visit(w, '2027-01-24')
    const [n] = visit(w, '2027-01-24')
    assert.equal(n.status, 'approved')
    assert.equal(n.warnings.filter(x => /changed after you opened/.test(x)).length, 1)
  })

  test('paid in parts that add up to the rent: nothing', () => {
    assert.equal(visit(world(w => { inv(w)['Amount Paid'] = 1100 }), '2027-01-25').length, 0)
  })
})

describe('paid by check', () => {
  test('marked paid in Stripe as a check: counts as paid, whatever amount came with it', () => {
    for (const amount of [1100, 0]) {
      assert.equal(visit(world(w => Object.assign(inv(w), { Status: 'paid', 'Amount Paid': amount })), '2027-01-25').length, 0)
    }
  })

  test('a check for part of it, typed into Amount Paid: asks for the rest', () => {
    const w = world(x => { inv(x)['Amount Paid'] = 1000 })
    assert.match(visit(w, '2027-01-23')[0].body, /\$100\.00 of it is still open/)
  })

  test('a tenant who always pays by check is switched off and hears nothing, month after month', () => {
    const w = world(x => { x.optOuts = ['recT1'] })
    for (const d of ['2027-01-23', '2027-01-25', '2027-02-25']) visit(w, d)
    assert.equal(w.table.length, 0)
  })
})

describe('switched off', () => {
  test('only that tenant: the other payer on the lease still gets theirs', () => {
    const w = world(x => {
      x.invoices.push(rec('recInv2', { ...inv(x), 'Run Key': 'recRow2:2027-01-20', Tenant: ['recT2'] }))
      x.optOuts = ['recT1']
    })
    assert.deepEqual(visit(w, '2027-01-23').map(n => n.tenant_id), ['recT2'])
  })

  test('switched off while one waits or is approved: it goes away', () => {
    for (const status of ['pending', 'approved']) {
      const w = world()
      visit(w, '2027-01-23')
      decide(w, status)
      w.optOuts = ['recT1']
      assert.equal(visit(w, '2027-01-23').length, 0)
    }
  })

  test('switched back on: a draft he never decided on returns', () => {
    const w = world()
    visit(w, '2027-01-23')
    w.optOuts = ['recT1']
    visit(w, '2027-01-23')
    w.optOuts = []
    assert.equal(visit(w, '2027-01-24').length, 1)
  })

  test('no tenant on the invoice: the lease tenant decides', () => {
    const w = world(x => { inv(x).Tenant = []; x.optOuts = ['recT1'] })
    assert.equal(visit(w, '2027-01-23').length, 0)
  })
})

describe('never the same reminder twice', () => {
  test('sixty days of opening the tab: one friendly and one firm', () => {
    const w = world()
    const sent = []
    for (let i = 0; i < 60; i++) {
      const today = new Date(Date.UTC(2027, 0, 20 + i)).toISOString().slice(0, 10)
      for (const n of [...visit(w, today)]) { n.status = 'sent'; sent.push(`${today} ${n.stage}`) }
      visit(w, today)
    }
    assert.deepEqual(sent, ['2027-01-23 friendly', '2027-01-25 firm'])
  })

  test('sent or skipped never comes back, even if a payment fails, the amount changes or he toggles the switch', () => {
    for (const status of ['sent', 'skipped']) {
      const w = world()
      visit(w, '2027-01-25')
      decide(w, status)
      inv(w).Status = 'processing'; visit(w, '2027-01-26')
      inv(w).Status = 'failed'; visit(w, '2027-01-27')
      inv(w)['Amount Paid'] = 500; visit(w, '2027-01-28')
      w.optOuts = ['recT1']; visit(w, '2027-01-28')
      w.optOuts = []
      assert.equal(visit(w, '2027-01-29').length, 0)
      assert.deepEqual(w.table.map(n => n.status), [status])
    }
  })

  test('approved, maybe sent but never marked, then a payment fails: not offered again', () => {
    const w = world()
    visit(w, '2027-01-25')
    decide(w, 'approved')
    inv(w).Status = 'processing'; visit(w, '2027-01-26')
    inv(w).Status = 'failed'
    assert.equal(visit(w, '2027-01-29').length, 0)
  })

  test('the firm notice replaces a friendly one still waiting, so he never has both', () => {
    for (const status of ['pending', 'approved']) {
      const w = world()
      visit(w, '2027-01-24')
      decide(w, status)
      assert.deepEqual(visit(w, '2027-01-25').map(n => n.stage), ['firm'])
      assert.deepEqual(visit(w, '2027-01-26').map(n => n.stage), ['firm'])
    }
  })

  test('two tabs at once: one row, and a stale tab cannot undo what he decided', () => {
    const w = world()
    visit(w, '2027-01-23', [])
    visit(w, '2027-01-23', [])
    assert.equal(w.table.length, 1)
    const stale = structuredClone(w.table)
    decide(w, 'sent')
    inv(w)['Amount Paid'] = 800
    visit(w, '2027-01-24', stale)
    assert.equal(w.table[0].status, 'sent')
  })

  test('the plan itself never asks for a reminder that is already saved', () => {
    const w = world()
    visit(w, '2027-01-23')
    for (const status of ['pending', 'approved', 'sent', 'skipped', 'cancelled', 'closed']) {
      w.table[0].status = status
      assert.deepEqual(planNudges({ ...w, existing: w.table, today: '2027-01-24' }).create, [], status)
    }
  })

  test('he opens the email while another look is already running: it does not start over', () => {
    const w = world(x => { x.units[0].fields['Grace Period Days'] = 7 })
    visit(w, '2027-01-25')
    decide(w, 'approved')
    const before = structuredClone(w.table)
    w.table[0].opened_at = '2027-01-27T15:00:00Z'
    visit(w, '2027-01-27', before)
    assert.equal(w.table[0].status, 'approved')
  })

  test('voided and sent again for the same due date: it does not start over', () => {
    const w = world()
    visit(w, '2027-01-23')
    decide(w, 'sent')
    inv(w).Status = 'void'
    w.invoices.push(rec('recInv2', { ...inv(w), Status: 'open', 'Stripe Invoice ID': 'in_2' }))
    assert.equal(visit(w, '2027-01-24').length, 0)
  })

  test('next month gets its own', () => {
    const w = world()
    visit(w, '2027-01-23')
    decide(w, 'sent')
    inv(w).Status = 'paid'
    w.invoices.push(rec('recInv2', { ...inv(w), Status: 'open', 'Run Key': 'recLeaseA:2027-02-20', 'Due Date': '2027-02-20' }))
    assert.deepEqual(visit(w, '2027-02-23').map(n => n.run_key), ['recLeaseA:2027-02-20'])
  })
})
