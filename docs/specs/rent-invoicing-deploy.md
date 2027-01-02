# Rent Invoicing (Stripe) — Deploy Note

Short, plain English, for Thomas to follow by hand.

## 1. What ships

- `rent-invoices` — admin-only edge function (`preview`, `send`, `late-fee-send`, `late-fee-skip`), plus `daily`, which the scheduler may also run
- `stripe-rent-webhook` — Stripe webhook endpoint
- Shared code in `supabase/functions/_shared/`:
  - `rentMath.js`
  - `rentPreview.js`
  - `rentSend.js`
  - `rentWebhook.js`
  - `rentLease.js`
  - `rentLateFee.js`
- The **Rent tab** on the Properties page (admin only)
- `src/lib/rentInvoices.js`

Nothing is deployed by the PR. Thomas deploys by hand.

## 2. Before deploying

- Airtable fields from spec section 3 exist (they do, see section 3d)
- Fill **Stripe Account** on each Property:
  - East Meadow Properties for all **except** 195 Kingwood Dr
  - 195 Kingwood Dr = Shepard Holdings
- Create Rent Schedule rows for each payer/payment plan
- Tick **Billing On** on each lease to bill
- Fix the data in spec section 4c

## 3. Secrets (Supabase dashboard → Edge Functions → Secrets)

| Secret | What | Where to get it |
|---|---|---|
| `STRIPE_EAST_MEADOW_KEY` | Restricted key, East Meadow account | Stripe → Developers → API keys → Create restricted key |
| `STRIPE_SHEPARD_HOLDINGS_KEY` | Restricted key, Shepard Holdings account | Same, in the Shepard Holdings account |
| `STRIPE_EAST_MEADOW_WEBHOOK_SECRET` (new) | Signing secret of the East Meadow webhook endpoint | Shown when the endpoint is created |
| `STRIPE_SHEPARD_HOLDINGS_WEBHOOK_SECRET` (new) | Signing secret of the Shepard Holdings webhook endpoint | Shown when the endpoint is created |

Restricted key permissions: **Write** Customers, Invoices, Invoice items; **Read** Charges (only used to link a dispute back to its invoice) and **Read** PaymentIntents (used before a late fee goes out, to see whether a bank payment for the rent is already on its way; without it every late fee stops with "Could not check the rent invoice in Stripe"). `AIRTABLE_PAT` must already have read/write on the Property Management base (`appeuX9BHNgVXxdYZ`).

## 4. Deploy commands

```
supabase functions deploy rent-invoices
supabase functions deploy stripe-rent-webhook --no-verify-jwt
```

One line on why: Stripe calls the webhook with no Supabase login; its signature is checked against the per-account secret instead. `rent-invoices` keeps JWT verification on and also checks the caller is an admin.

## 5. Webhook endpoints (one per Stripe account)

- **East Meadow**: `https://<supabase-project>.supabase.co/functions/v1/stripe-rent-webhook?account=east_meadow`
- **Shepard Holdings**: `https://<supabase-project>.supabase.co/functions/v1/stripe-rent-webhook?account=shepard_holdings`

Events to subscribe:
- `invoice.sent`
- `invoice.paid`
- `invoice.payment_failed`
- `invoice.voided`
- `invoice.marked_uncollectible`
- `payment_intent.processing`
- `charge.refunded`
- `charge.dispute.created`

## 6. Test mode first

Set test-mode keys and test webhook secrets under the same names, run the done-tests in spec sections 10 and 11 (preview returns expected rows; send with no key returns "Stripe key not set" per row and no leaked drafts; webhook rejects bad signatures; paying a test invoice moves the row to `processing` then `paid`; invoices without the rent metadata are ignored), then swap in live keys.

## 7. Past Due and late fees

What it does: the daily check marks an unpaid rent invoice Past Due once the unit's grace period is over, and drafts one late fee. The draft is a Lease Invoice row (Kind `Late fee`, Status `draft`). It waits in the Rent tab until you tap **Send** or **Skip**. The daily check never talks to Stripe and sends nothing.

Before you turn it on:

1. On each Rental Unit, fill in **Grace Period Days**, **Late Fee Amount** and **Late Fee Cap Percent** from the signed lease (spec section 4). Blank on every unit on Dec 30. Type the cap as 10 in Airtable so it shows 10%. A unit with a blank gets no fee, and the Rent tab says which field is missing.
2. For a payment plan with its own fee, fill in **Late Fee Override** on its Rent Schedule rows.
3. Add **Read** PaymentIntents to the East Meadow and Shepard Holdings keys (section 3).
4. Deploy:

```
supabase functions deploy rent-invoices
supabase functions deploy stripe-rent-webhook --no-verify-jwt
supabase functions deploy send-daily-digest
```

   The digest changes because it looked for a status of `past_due`, and the real one is `Past Due`. Before running that last line, check how that function is deployed today and keep its JWT setting.
5. Try it by hand first: Rent tab, **Check for late rent**. Same check, no schedule needed.
6. When that looks right, run `supabase/migrations/20261230120000_rent_daily_cron.sql` in the Supabase SQL editor. It runs once a day at 7:30 AM Central in winter and 8:30 AM in summer, and uses the `bookkeeping_cron_key` already in Vault. To stop it: `select cron.unschedule('rent-daily');`

Rules:

- **Day count** follows spec section 3b: the due date is grace day 1. Rent due the 23rd with 5 days is on time through the 27th and Past Due on the 28th. Section 6 of the spec words it as "past the due date plus Grace Period Days", which would be the 29th. The code uses 3b, the lease's own wording.
- **Sunday**: a last grace day on a Sunday moves to Monday. Holidays are not handled: wait a day before you tap Send.
- **Amount**: the smaller of the fee (or the row's override) and the cap percent of the rent still unpaid. It is worked out again, live from Stripe, when you tap Send.
- **One fee** per rent invoice. Skip is final.
- **Send is off** once the rent is paid, or while a bank payment is clearing.
- The fee invoice is due 7 days after you send it (`LATE_FEE_DUE_DAYS` in `rentLateFee.js`). The spec doesn't name a due date.
- Push alerts and the returned payment fee are not built.

## 8. Rolling back

- Delete or disable the two Stripe webhook endpoints
- `supabase functions delete rent-invoices` / `stripe-rent-webhook` if needed
- Late rent only: `select cron.unschedule('rent-daily');` in the SQL editor. Drafts just sit there and are never sent on their own
- Lease Invoice rows stay in Airtable