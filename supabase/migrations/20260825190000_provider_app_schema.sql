-- TaskLocal Provider App — schema additions
-- This migration is additive only. It does not modify or drop any existing
-- tables, columns, or policies owned by the other three TaskLocal products
-- (Customer App, Matching Chatbot, Trust & Safety Dashboard) that share this
-- database. It only:
--   1. Adds a new `providers` table (auth.users -> provider_id link), which
--      did not exist before.
--   2. Adds missing UPDATE/DELETE policies on `Listings` scoped to the
--      owning provider (previously only SELECT/INSERT existed).
--   3. Adds a read policy on `trust_safety` (previously RLS was ON with NO
--      policies at all, meaning nobody could read it via the API) so the
--      Provider App can show reviews/ratings and compute earnings.

-- ============================================================
-- 1. providers table — links a Supabase Auth user to a provider_id
-- ============================================================
create table if not exists public.providers (
  provider_id   text primary key,
  user_id       uuid not null unique references auth.users(id) on delete cascade,
  display_name  text,
  email         text,
  bio           text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint providers_provider_id_format check (provider_id ~ '^prov_\d{5}$')
);

alter table public.providers enable row level security;

drop policy if exists providers_select_all on public.providers;
create policy providers_select_all
  on public.providers
  for select
  to anon, authenticated
  using (true);

drop policy if exists providers_insert_own on public.providers;
create policy providers_insert_own
  on public.providers
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists providers_update_own on public.providers;
create policy providers_update_own
  on public.providers
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- keep updated_at fresh
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists providers_set_updated_at on public.providers;
create trigger providers_set_updated_at
  before update on public.providers
  for each row
  execute function public.set_updated_at();

-- ============================================================
-- 2. Listings — add owner-scoped UPDATE/DELETE (SELECT/INSERT already exist)
-- ============================================================
drop policy if exists listings_update_own on public."Listings";
create policy listings_update_own
  on public."Listings"
  for update
  to authenticated
  using (
    exists (
      select 1 from public.providers p
      where p.provider_id = "Listings".provider_id
        and p.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.providers p
      where p.provider_id = "Listings".provider_id
        and p.user_id = auth.uid()
    )
  );

drop policy if exists listings_delete_own on public."Listings";
create policy listings_delete_own
  on public."Listings"
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.providers p
      where p.provider_id = "Listings".provider_id
        and p.user_id = auth.uid()
    )
  );

-- Tighten insert to the owning provider for authenticated users, in addition
-- to the pre-existing permissive "listings_insert_anon" policy (left as-is
-- for backward compatibility with other products' seed/test scripts).
drop policy if exists listings_insert_own on public."Listings";
create policy listings_insert_own
  on public."Listings"
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.providers p
      where p.provider_id = "Listings".provider_id
        and p.user_id = auth.uid()
    )
  );

-- ============================================================
-- 3. trust_safety — add read access (RLS was ON with zero policies)
-- ============================================================
drop policy if exists trust_safety_select_all on public.trust_safety;
create policy trust_safety_select_all
  on public.trust_safety
  for select
  to anon, authenticated
  using (true);
