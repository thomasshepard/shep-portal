-- Architecture page: saved architecture notes + one SVG diagram per entry.
-- Admin-only (read and write). Content lives in this table, never in the public repo.
-- Run once in the Supabase SQL editor. Not run automatically.

create table if not exists public.architecture_entries (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  entry_date  date not null default current_date,
  notes       text not null default '',
  diagram_svg text not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references auth.users(id) default auth.uid(),
  constraint architecture_entries_svg_size check (char_length(diagram_svg) <= 400000)
);

create index if not exists architecture_entries_date_idx
  on public.architecture_entries (entry_date desc, created_at desc);

alter table public.architecture_entries enable row level security;

create policy "architecture_entries select" on public.architecture_entries
  for select using (is_admin());
create policy "architecture_entries insert" on public.architecture_entries
  for insert with check (is_admin());
create policy "architecture_entries update" on public.architecture_entries
  for update using (is_admin()) with check (is_admin());
create policy "architecture_entries delete" on public.architecture_entries
  for delete using (is_admin());
