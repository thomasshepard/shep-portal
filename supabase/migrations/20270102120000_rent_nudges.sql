-- Late rent reminder drafts. They wait here for an admin to approve, edit or skip.
-- Nothing in the app or the database sends them. Run once in the Supabase SQL editor.
-- Replaces 20261220120000_rent_nudges.sql from PR #113, which never reached main.
-- If that one was ever run, its tables hold only drafts: drop them before this.

create table if not exists public.rent_nudges (
  id               uuid primary key default gen_random_uuid(),
  run_key          text not null,             -- Lease Invoice Run Key: one per rent invoice
  stage            text not null check (stage in ('friendly', 'firm')),
  lease_invoice_id text not null,             -- Airtable Lease Invoice record id
  tenant_id        text not null default '',  -- Airtable Tenants record id
  tenant_name      text not null default '',
  email            text not null default '',
  phone            text not null default '',  -- only when OK to Text
  address          text not null default '',
  due_date         date,
  unpaid_cents     integer not null default 0,
  subject          text not null default '',
  body             text not null,             -- as drafted
  edited_body      text,                      -- as approved, if edited
  warnings         jsonb not null default '[]'::jsonb,
  -- What each status means: supabase/functions/_shared/rentNudges.js
  status           text not null default 'pending'
                   check (status in ('pending', 'approved', 'sent', 'skipped', 'cancelled', 'closed')),
  opened_at        timestamptz,               -- he opened the email or copied the text
  decided_at       timestamptz,
  decided_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  -- The same reminder can never exist twice.
  unique (run_key, stage)
);

alter table public.rent_nudges enable row level security;

-- Admin only: tenant names, emails and phone numbers.
drop policy if exists "rent_nudges admin all" on public.rent_nudges;
create policy "rent_nudges admin all" on public.rent_nudges
  for all using (is_admin()) with check (is_admin());

-- The per-tenant off switch. A tenant listed here gets no late rent reminders.
create table if not exists public.rent_nudge_optouts (
  tenant_id   text primary key,               -- Airtable Tenants record id
  tenant_name text not null default '',
  created_at  timestamptz not null default now()
);

alter table public.rent_nudge_optouts enable row level security;

drop policy if exists "rent_nudge_optouts admin all" on public.rent_nudge_optouts;
create policy "rent_nudge_optouts admin all" on public.rent_nudge_optouts
  for all using (is_admin()) with check (is_admin());

-- The policies above still decide which signed-in users get through.
grant select, insert, update, delete on public.rent_nudges, public.rent_nudge_optouts to authenticated;
