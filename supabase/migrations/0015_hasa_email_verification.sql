-- 0015 Hasa: email verification for Hasa email/password sign-ups. Earl, 2026-12-14 ("let's have a verification step"), mail via Brevo.
-- Why: Chainage's trigger auto_confirm_email (BEFORE INSERT on auth.users) confirmed every sign-up without proof the person owns
-- the address; Supabase later links a Google login to an account with the same confirmed email, so someone could register
-- another person's email and end up sharing that person's account.
-- Change: auto_confirm_email no longer confirms Hasa email sign-ups (raw_user_meta_data.app = 'hasa', provider 'email'); Supabase's
-- own "Confirm email" then sends the link (needs custom SMTP: Brevo, set in Auth → SMTP Settings BEFORE applying this).
-- Exception: a sign-up that carries the vault's current, unexpired capture code (raw_user_meta_data.vault_capture, checked against
-- hasa_vault_config.capture_token_hash) is still confirmed, so test accounts with made-up emails keep working. The code is removed
-- from the stored metadata either way. Chainage sign-ups and Google/other providers are confirmed exactly as before.
-- Additive (create or replace, no drop, no row changes). Existing accounts are untouched (all already confirmed).
-- Undo: re-create the old body:
--   create or replace function public.auto_confirm_email() returns trigger language plpgsql security definer set search_path to 'public'
--   as $f$ begin if new.email_confirmed_at is null then new.email_confirmed_at := now(); end if; return new; end; $f$;

create or replace function public.auto_confirm_email()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_token text;
begin
  if coalesce(new.raw_user_meta_data->>'app', '') = 'hasa' and coalesce(new.raw_app_meta_data->>'provider', 'email') = 'email' then
    v_token := new.raw_user_meta_data->>'vault_capture';
    new.raw_user_meta_data := new.raw_user_meta_data - 'vault_capture';
    if v_token is not null and length(v_token) between 32 and 128 and exists (
         select 1 from public.hasa_vault_config c
          where c.id = 1 and c.capture_expires_at > now()
            and c.capture_token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex')) then
      if new.email_confirmed_at is null then new.email_confirmed_at := now(); end if;   -- vault test account
    end if;
    return new;   -- every other Hasa email sign-up confirms through the emailed link
  end if;
  if new.email_confirmed_at is null then
    new.email_confirmed_at := now();
  end if;
  return new;
end;
$function$;
