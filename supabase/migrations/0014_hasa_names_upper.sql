-- 0014 Hasa: names in UPPERCASE. Earl, 2026-12-14: "set the first name and last name of users in all uppercase format".
-- A trigger on hasa_profiles trims and uppercases first_name, last_name and full_name (full_name too, because it is shown
-- wherever first/last are missing, e.g. Google sign-ins) on every insert and on every update of those columns: sign-up,
-- the Account page, Google profiles made by hasa_ensure_profile and admin edits all go through it.
-- Chainage's own table (public.profiles) is not touched.
-- Additive only (no drop, no row changes), so it applies without the connector's approval card. Existing rows are converted
-- by supabase/seed/names_upper_backfill.sql, a one-line update Earl runs in the Supabase SQL editor (or approves here).
-- Undo:
--   drop trigger if exists hasa_profiles_names_upper on public.hasa_profiles; drop function if exists public.hasa_names_upper();

create or replace function public.hasa_names_upper() returns trigger language plpgsql set search_path = public as $$
begin
  new.first_name := nullif(upper(btrim(new.first_name)), '');
  new.last_name := nullif(upper(btrim(new.last_name)), '');
  new.full_name := nullif(upper(btrim(new.full_name)), '');
  return new;
end $$;
revoke all on function public.hasa_names_upper() from public, anon, authenticated;
create or replace trigger hasa_profiles_names_upper before insert or update of first_name, last_name, full_name on public.hasa_profiles
  for each row execute function public.hasa_names_upper();
