-- Late-rent nudge drafts. Drafts wait here for Thomas to approve, edit or skip.
-- Nothing in this table is ever sent automatically (drafts are emails; sending is manual). Run once in the Supabase SQL editor.

create table if not exists public.rent_nudges (
  id               uuid primary key default gen_random_uuid(),
  lease_invoice_id text not null,             -- Airtable Lease Invoice record id
  run_key          text not null default '',
  stage            text not null check (stage in ('friendly', 'firm')),
  tenant_name      text not null default '',
  tenant_id        text not null default '',  -- Airtable Tenants record id
  email            text not null default '',
  subject          text not null default '',
  phone            text not null default '',  -- only set when OK to Text, for the optional manual text
  address          text not null default '',
  due_date         date,
  amount_cents     integer not null default 0,
  late_fee_cents   integer,
  body             text not null,             -- draft as generated
  edited_body      text,                      -- Thomas's edit, if any
  warnings         jsonb not null default '[]'::jsonb,
  status           text not null default 'pending'
                   check (status in ('pending', 'approved', 'skipped', 'cancelled')),
  decided_at       timestamptz,
  decided_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  unique (lease_invoice_id, stage)
);

create index if not exists rent_nudges_status_idx on public.rent_nudges (status, created_at desc);

alter table public.rent_nudges enable row level security;

-- Admin only (tenant phone numbers and message text).
create policy "rent_nudges admin all" on public.rent_nudges
  for all using (is_admin()) with check (is_admin());

-- Per-tenant switch: tenants listed here get no late-rent reminders (e.g. they pay by check).
create table if not exists public.rent_nudge_optouts (
  tenant_id   text primary key,               -- Airtable Tenants record id
  tenant_name text not null default '',
  created_at  timestamptz not null default now()
);

alter table public.rent_nudge_optouts enable row level security;

create policy "rent_nudge_optouts admin all" on public.rent_nudge_optouts
  for all using (is_admin()) with check (is_admin());
