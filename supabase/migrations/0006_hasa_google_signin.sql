-- 0006 Google sign-in for Hasa: keep Google users out of Chainage's profiles table.
-- Target: Supabase project ryanmyywhrcdgdbdzwup (shared with Chainage production).
--
-- Why: Chainage's handle_new_user() (trigger on auth.users) skips accounts whose metadata says app = 'hasa'.
-- Email sign-ups from Hasa carry that tag, but a Google (OAuth) sign-up can't carry custom metadata,
-- so without this change every new Google user would also get a Chainage student profile.
-- Chainage has no Google sign-in (all existing identities are 'email', checked 2026-12-12), so any account
-- whose first provider is Google came from Hasa. hasa_ensure_profile() still creates the Hasa profile on first sign-in.
--
-- Only the early-return line changes; the insert is the live definition copied as-is (2026-12-12).
--
-- Rollback (restores the 2026-12-12 definition):
--   create or replace function public.handle_new_user() returns trigger language plpgsql security definer
--   set search_path to 'public' as $f$ begin
--     if new.raw_user_meta_data->>'app' = 'hasa' then return new; end if;
--     insert into public.profiles (id, email, full_name, first_name, last_name, section, role)
--     values (new.id, new.email, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'first_name',
--             new.raw_user_meta_data->>'last_name', new.raw_user_meta_data->>'section', 'student');
--     return new; end; $f$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.raw_user_meta_data->>'app' = 'hasa'
     or coalesce(new.raw_app_meta_data->>'provider', 'email') <> 'email' then
    return new;
  end if;
  insert into public.profiles (id, email, full_name, first_name, last_name, section, role)
  values (
    new.id, new.email,
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'first_name',
    new.raw_user_meta_data->>'last_name',
    new.raw_user_meta_data->>'section',
    'student'
  );
  return new;
end;
$function$;
