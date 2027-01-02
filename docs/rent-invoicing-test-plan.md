# Rent invoicing: test plan and test-mode run

Dec 22, 2026 · for Thomas

Covers the rent invoicing code on `main` (spec `docs/specs/rent-invoicing.md`, PR #81 and the lease-driven invoices from PR #100). Two parts:

1. **Automated tests** that run with no Stripe keys: `node --test tests/` (all of them) or `node --test tests/rentScenarios.test.mjs` (just these cases). They run the real preview, send and webhook code against a fake Airtable and a fake Stripe per account.
2. **A live run in Stripe test mode** that you do by hand, at the end of this file. Nothing goes to a real tenant: Stripe sends no invoice emails in test mode, and the only billing row turned on is the TEST payer.

Cases marked **phase 2** need code that isn't built yet. They are in the test file as `todo` tests: each one states what the spec expects, shows up as TODO in the test output, and will start passing (and can be un-marked) once that code exists.

## 1. Cases

| # | Case | Status today | Automated | Live run |
|---|---|---|---|---|
| T1 | Send and pay with the Stripe test bank account; row goes open, processing, paid, with amount and date paid | Works | Yes | Steps 5 to 7 |
| T1 | Late or repeated Stripe events never move a paid row backwards | Works | Yes | No |
| T2 | Same Run Key sent twice makes nothing new (second press, same key twice in one send, two tabs with Stripe search lagging) | Works | Yes | Step 8 |
| T2 | The same month's rent goes out once when a lease moves between lease billing and billing rows, a row is replaced or edited, the due day moves, or two sends run together; a voided invoice, the other payer's share and the next month still go out | Works | Yes (`rentDoubleBilling.test.mjs`) | No |
| T2 | Two tabs sending at once leave one Airtable row | **Small gap**: Stripe still has one invoice, but the second tab adds a second Lease Invoice row. One tab is safe (Send is disabled while sending) | todo | No |
| T2 | A send that stopped after Stripe finalized the invoice can be finished in the portal | **Small gap**: the row waits under Open invoices as `draft` with the reason; press Send on that invoice in Stripe | todo | No |
| T3 | Failed ACH payment marks the row `failed`; paying again from the same link goes processing then paid | Works | Yes | Step 6 |
| T3 | Failure Reason says the bank's reason (like insufficient funds) | **Phase 2**: it reads "Payment failed" today | todo | Step 6 shows it |
| T3 | Failed payment drafts the Returned Payment Fee | **Phase 2** | todo | No |
| T4 | Late fee math: smaller of $55 and 10% of what's unpaid; due date is grace day 1 (due the 23rd, late after the 27th) | Works (math only) | Yes | No |
| T4 | Sunday rule: last grace day on a Sunday moves to Monday | Works | Yes | No |
| T4 | Daily job marks Past Due after grace; processing, paid, void and draft never are | Works, once deployed and scheduled | Yes (`rentLateFee.test.mjs`) | No |
| T4 | Past Due makes one draft Late fee for Send or Skip; double runs, part payments, payment landing before Send | Works, once deployed | Yes (`rentLateFee.test.mjs`) | No |
| T5 | 195 Kingwood bills in the Shepard Holdings account, with its own Stripe customer and its own webhook secret | Works | Yes | Optional step 12 |
| T5 | A Shepard Holdings event sent to the East Meadow URL is refused | Works | Yes | No |
| T6 | 589 Dyer plan: $475 on the 19th and $475 on the 1st, two invoices, each 10 days ahead with its own Run Key; can't send if they don't add up to $950 | Works | Yes | No |
| T6 | $45 fee and own grace period per installment (Late Fee Override) | Works | Yes | No |
| T7 | Refund marks `refunded`; dispute marks `disputed` (looked up in the right account); void frees the Run Key | Works. A partial refund also shows `refunded` | Yes | Steps 9 and 10 |
| T7 | Push alerts for failed, refunded, disputed, past due | **Phase 2** | todo | No |
| T8 | Invoices without the rent metadata are ignored: hand-made, Happy Cuts, old Feb 2025 test rows | Works | Yes | Step 11 |
| T9 | Bad signature, wrong secret, old timestamp, no header, unknown account all get 400 and write nothing | Works | Yes | Step 11 |
| T10 | Happy Cuts is separate: own key and secret, no shared code, a Happy Cuts account on a property is never billed for rent | Works | Yes | Step 13 |
| T11 | Webhook endpoint must use API version **2024-12-18.acacia** | See note below | Yes | Steps 2 and 3 |
| T12 | Test-run safety on the real 182 Virginia lease | See note below | Yes | Steps 0 and 14 |

The automated count on Dec 30: 215 passing tests across the repo and 5 to-do (phase 2 or small gaps).

### Things the tests turned up

- **Late fee cap (fixed Dec 30).** Late Fee Cap Percent is an Airtable percent field, and the API returns 10% as 0.1. The code read that as 0.1%, so a $55 fee on $1,100 rent would have shown as $1.10. Nothing billed a fee yet, so no invoice was affected.
- **Rent can still be billed twice one way (open).** If a lease is billed from the lease itself, and a Rent Schedule row for the same due day is added afterward, that month shows under Due to go out again. Until that is fixed, add billing rows only before that month's invoice goes out.
- **A stopped rent send may still go out (open).** Rent invoices are made with Stripe's `auto_advance` on, and Stripe finalizes and emails such drafts by itself after about an hour. So a draft stopped because its total was wrong should be deleted in Stripe right away. Late fees have it off.

- **Webhook API version (T11).** The code finds the invoice for `payment_intent.processing` and `charge.refunded` through an `invoice` field that Stripe removed from those objects in API 2025-03-31.basil. If the webhook endpoint is made on a newer version, `processing` and `refunded` are silently ignored (paid, failed and disputed still work). So when you make the endpoints, pick API version 2024-12-18.acacia, the version the code uses. Updating the code for newer versions is a phase 2 item.
- **Leftover test invoices block real ones (T12).** The TEST billing row is on the real 182 Virginia lease. Its test invoice counts as "this lease is billed for that due date", so the real invoice for the same date won't show until the test row in Lease Invoice is set to `void`. Step 14 covers this.
- **Address on the 182 Virginia invoice.** The 182 Virginia rental unit links to the property record "188 Virginia St Cookeville TN", so the Stripe invoice will say "Rent for 188 Virginia St Cookeville TN". Worth fixing in Airtable before the first live invoice to Tristan and Katelyn.
- **Late-rent text drafts (PR #113) aren't on `main`.** #113 was merged into the `feature/rent-autopilot-step1` branch after #100 had already merged, so its code (`rentNudges.js`, the nudges panel, migration `20261220120000_rent_nudges.sql`) never reached `main`.
- **Payment plan wording.** Each 589 Dyer installment reads "Your share of December rent, 589 Dyer Cemetery Rd ($475.00 of $950.00)". Fine, but it reads like a split between roommates.

## 2. Live run in Stripe test mode (Thomas, by hand)

About 30 minutes. You need the Stripe dashboard for East Meadow Properties (and Shepard Holdings only for the optional step 12), the Supabase dashboard, and the PC session for the deploy commands. Never paste a key into chat; keys go only into Supabase.

Supabase project: `zhboqhhjijktsanxhwjv`.

### Step 0. Check nothing real can be billed

Checked in Airtable on Dec 22: the only lease with **Billing On** is 182 Virginia (Tristan Smith and Katelyn Holder), and its only active Rent Schedule row is "TEST 182 Virginia, Thomas, 24th", payer **TEST PAYER - Thomas** (`recZEik11AjZ2JpRY`). While that row is active, the real tenants aren't billed for this lease. Don't tick Billing On anywhere else until the test is done.

### Step 1. Test-mode API key (East Meadow)

1. Stripe dashboard, East Meadow Properties account, switch to **Test mode** (or a sandbox).
2. Developers, API keys, **Create restricted key**. Permissions: **Write** Customers, Invoices, Invoice items; **Read** Charges and PaymentIntents. Everything else None.
3. Supabase dashboard, Edge Functions, **Secrets**: set `STRIPE_EAST_MEADOW_KEY` to that key (it starts `rk_test_`).
4. Stripe, test mode, Settings, Payment methods: make sure **ACH Direct Debit** (US bank account) is on.

### Step 2. Test-mode webhook (East Meadow)

1. Stripe, test mode, Workbench, **Webhooks**, **Create new destination**.
2. **API version: 2024-12-18.acacia** (not the newest; see T11). If that version isn't in the list, stop here and say so: the code needs a small update for newer versions first.
3. Events on your account. Select these 8: `invoice.sent`, `invoice.paid`, `invoice.payment_failed`, `invoice.voided`, `invoice.marked_uncollectible`, `payment_intent.processing`, `charge.refunded`, `charge.dispute.created`.
4. Webhook, endpoint URL: `https://zhboqhhjijktsanxhwjv.supabase.co/functions/v1/stripe-rent-webhook?account=east_meadow`
5. Create it, reveal the **Signing secret** (starts `whsec_`), and set it in Supabase as `STRIPE_EAST_MEADOW_WEBHOOK_SECRET`.

### Step 3. Shepard Holdings (only for optional step 12)

Same as steps 1 and 2 in the Shepard Holdings account: key into `STRIPE_SHEPARD_HOLDINGS_KEY`, endpoint URL ending `?account=shepard_holdings`, API version 2024-12-18.acacia, same 8 events, secret into `STRIPE_SHEPARD_HOLDINGS_WEBHOOK_SECRET`.

### Step 4. Deploy (PC, in the shep-portal folder, on the latest `main`)

```
git pull
supabase functions deploy rent-invoices
supabase functions deploy stripe-rent-webhook --no-verify-jwt
```

Deploy again after you change any secret, so the functions start with the new values.

### Step 5. Send the test invoice

1. Portal, Properties, **Rent** tab, refresh. **Due to go out** should show one row: "TEST 182 Virginia, Thomas, 24th", $1,100, East Meadow, no problems. If anything else shows, stop.
2. Tick only that row, Send selected, confirm.
3. Expect: the row moves to **Open invoices** as `open` with a Stripe link. In Stripe test mode, one invoice for TEST PAYER, $1,100, bank only. **No email arrives**: Stripe sends no invoice emails in test mode, so use the link.
4. In Airtable, Lease Invoice has one row with that Run Key, Status `open`.

### Step 6. Failed payment, then paid (T3)

1. Open the invoice link from the Rent tab. Pay by **US bank account**, choose to enter bank details manually: routing `110000000`, account `000222222227` (Stripe's "insufficient funds" test account). If it asks to verify with micro-deposits, enter `32` and `45` (or code `SM11AA`).
2. Expect: the row goes `processing`, then `failed`. Failure Reason will say "Payment failed" (the bank's reason is phase 2).
3. Open the same link again and pay with account `000123456789` (always succeeds), routing `110000000`.
4. Expect: `processing`, then `paid` within a minute, with Amount Paid $1,100 and Paid Date. Test payments settle right away, so `processing` may only flash; Last Webhook Event on the row shows the latest event.

### Step 7. Check every webhook delivery

Stripe, Workbench, Webhooks, your endpoint, **Event deliveries**: every event should show 200. Any 400 means the signing secret in Supabase doesn't match this endpoint.

### Step 8. Send twice (T2)

Refresh the Rent tab. The TEST row should not be in Due to go out. Nothing to send means nothing new can be made.

### Step 9. Refund (T7)

Stripe test mode, Payments, open the $1,100 payment, **Refund** in full. Expect the row to show `refunded`.

### Step 10. Dispute (T7)

1. In Airtable, change the TEST Rent Schedule row's **Due Day** from 24 to 25 (a new month key, so a new invoice). Refresh the Rent tab: one TEST row due Dec 25, with an amber note that the Dec 24 rent already went out. That note is right, and the send box shows it again before you confirm.
2. Send it, then pay with routing `110000000`, account `000555555559` (Stripe's dispute test account).
3. Expect `paid`, then `disputed`.
4. Set Due Day back to 24.

### Step 11. Ignored events and bad signatures (T8, T9)

1. In Stripe test mode, make an invoice by hand for any test customer and mark it paid outside Stripe. Event deliveries show 200, and nothing changes in Lease Invoice.
2. A bad signature gets 400. This is safe to run, it changes nothing:

```
curl -i -X POST "https://zhboqhhjijktsanxhwjv.supabase.co/functions/v1/stripe-rent-webhook?account=east_meadow" -H "stripe-signature: t=1,v1=bad" -d "{}"
```

Expect `400` and `{"error":"Invalid signature"}`.

### Step 12. Optional: Kingwood in Shepard Holdings (T5)

Covered by the automated tests. To see it live: set **Stripe Account** on the 195 Kingwood property to Shepard Holdings, add a Rent Schedule row on the Kingwood lease with payer TEST PAYER (Full, Due Day 19, Active), tick **Billing On** on the Kingwood lease, send it, and check the invoice lands in the Shepard Holdings test account and goes `paid` with account `000123456789`. Afterward untick Active on that row and set its Lease Invoice row to `void` (step 14).

### Step 13. Happy Cuts (T10)

Don't change anything for Happy Cuts: it uses its own live key (`STRIPE_HAPPY_CUTS_KEY`) and webhook, which the rent code never reads. Swapping it to test mode would stop real lawn invoices. Your next normal Happy Cuts invoice marking paid as usual is the check.

### Step 14. Clean up before live keys

1. Lease Invoice: set every test row (Tenant = TEST PAYER) to `void`, or delete them. Until then they block the real 182 Virginia invoice for the same due date (T12).
2. Rent Schedule: untick **Active** on the TEST row (or delete it), plus any Kingwood test row. 182 Virginia then bills from the lease itself to Tristan.
3. Delete the TEST PAYER tenant once nothing links to it.
4. Fix the 182 Virginia unit's property link if the invoice should say 182, not 188.
5. Swap to live: live restricted keys under the same two key names, live webhook endpoints (API version 2024-12-18.acacia, same 8 events, same URLs), their signing secrets under the same two secret names, then deploy both functions again.
