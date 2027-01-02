# Late rent reminders

What it does: drafts a friendly reminder on day 3 after the due date and a firmer notice on day 5. The drafts wait at the top of the Rent tab. **Nothing in the app sends them.** You approve one, then send it from your own mail app.

This is the reminder half of PR #113, brought onto current `main`.

## Rules

- Only rent invoices the portal sent (they have a Run Key), because Stripe keeps their status up to date. Older hand-made invoices get no reminders.
- Unpaid means `open`, `failed` or `Past Due`. Reminders stop once the rent is paid or a bank payment has started. If that payment fails, a draft you hadn't decided on comes back.
- Part paid: the text asks for what is left, from **Amount Paid** on the Lease Invoice row. Stripe's update for a part payment doesn't reach Airtable on its own yet.
- Paid by check: mark the invoice paid in Stripe ("Paid outside of Stripe"), or type a part payment into **Amount Paid**. For a tenant who always pays by check, switch reminders off under **Reminders by tenant**.
- One friendly and one firm reminder per rent invoice, ever. The database refuses a second one.
- The firm notice names the late fee only when the unit has grace days, a fee and a cap. It uses the same terms and dates as the late fee drafts (#127).
- Drafts are made and checked when the Rent tab opens or comes back into view. The rent is checked again when you approve, open or copy one. There is no background job.
- Opening or copying a reminder is written down, because it may have gone out from there. It is never offered as new again.
- Holidays aren't worked out. If the last grace day was a holiday, wait a day before a notice that names a late fee.

## Setup

1. Run `supabase/migrations/20270102120000_rent_nudges.sql` in the Supabase SQL editor. Until then the card says it isn't set up.
2. In the Rent tab, switch off anyone who pays by check.

No new keys, and the reminders need no function. This branch also fixes the 10% late fee cap that was read as 0.1%, and the Sunday grace rule. The Rent tab's own table shows those only after `rent-invoices` is redeployed.

## What automatic sending would take

Not built. Each of these comes first:

1. **Thomas's yes** to emails going out with nobody looking, and to the exact words of both.
2. **A sender.** The portal's emails use Resend's test address, which only delivers to the account owner. Tenants need a sending domain verified in Resend, with replies going to his inbox.
3. **A daily function.** Today's drafting runs in the browser. It would move to an edge function on a schedule, behind the strict cron key that #127 adds.
4. **A live Stripe check right before each email**, for a payment that is done, part done or on its way. Airtable can lag.
5. **Send once, even if the job runs twice or dies partway:** mark the row as sending before the email goes, and give Resend the same idempotency key on a retry.
6. **Check payers switched off and tenant emails checked** before the first run.
7. **A master off switch and a dry run**, so the first week only lists what it would have sent.
8. **Stripe's own reminder emails off**, or tenants get both.
