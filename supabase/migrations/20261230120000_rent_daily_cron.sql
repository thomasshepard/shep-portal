-- NOT APPLIED. Run by hand in the Supabase SQL editor (db push doesn't work in
-- this repo), after rent-invoices is deployed with the 'daily' action.
-- See docs/specs/rent-invoicing-deploy.md, section 7.
--
-- Once a day, 13:30 UTC (7:30 AM Central in winter, 8:30 AM in summer), marks
-- unpaid rent invoices Past Due after the unit's grace period and drafts late
-- fees. It writes Airtable only. It never calls Stripe and sends nothing: a
-- draft fee waits in the Rent tab for Send or Skip.
--
-- Auth: same pattern as bookkeeping-sync-feed. The public anon key only passes
-- the gateway. The function checks x-cron-key (read from Vault at call time),
-- and that key can only run 'daily'.
--
-- To stop it: select cron.unschedule('rent-daily');

select cron.schedule(
  'rent-daily',
  '30 13 * * *',
  $$
    select net.http_post(
      url     := 'https://zhboqhhjijktsanxhwjv.supabase.co/functions/v1/rent-invoices',
      headers := jsonb_build_object(
        'Content-Type',  'application/json',
        'apikey',        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpoYm9xaGhqaWprdHNhbnhod2p2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMxNTgxNTAsImV4cCI6MjA4ODczNDE1MH0.LC_sE9nWjgguGB5_8cbYz88btqBfjJU4AyoK7FafrvU',
        'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpoYm9xaGhqaWprdHNhbnhod2p2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzMxNTgxNTAsImV4cCI6MjA4ODczNDE1MH0.LC_sE9nWjgguGB5_8cbYz88btqBfjJU4AyoK7FafrvU',
        'x-cron-key',    coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'bookkeeping_cron_key'), '')
      ),
      body    := '{"action": "daily"}'::jsonb,
      timeout_milliseconds := 60000
    )
  $$
);
