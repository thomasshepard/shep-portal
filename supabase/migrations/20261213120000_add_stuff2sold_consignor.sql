-- Stuff2Sold consignor accounts (/my-items).
--
-- stuff2sold_consignor: this login belongs to a person who left items with
-- Stuff2Sold. The app keeps them on /my-items only, airtable-proxy refuses
-- every request from them, and the stuff2sold-consignor edge function shows
-- them only the items linked to the Consignors row whose Email matches their
-- login email.
--
-- Deliberately not named can_*: ai-proxy lets any account with a can_* flag
-- spend AI requests, and a consignor should not.
--
-- Run once in the Supabase SQL editor (supabase db push is not used here).
-- To give someone access later: create their login in Admin > Users with no
-- other flags, then
--   update public.profiles set stuff2sold_consignor = true where email = '<their email>';
-- (Only admins can update profiles, per the existing RLS policy.)

alter table public.profiles add column if not exists stuff2sold_consignor boolean not null default false;
