-- 0015 Hasa: new accounts are Google-only. Earl, 2026-12-14 ("would it be simpler if we only use google accounts?" → "yes").
-- Why: Chainage's trigger auto_confirm_email (BEFORE INSERT on auth.users) confirmed every email/password sign-up without proof the
-- person owns the address, and Supabase links a later Google login to an account with the same confirmed email, so anyone could
-- register another person's email and end up sharing their account. Hasa and Chainage share auth, so marking sign-ups "hasa" is not
-- enough: any email sign-up (even one sent straight to the API without that marker) has to be refused.
-- Change (same trigger, same name):
--   * provider 'email' (email/password sign-up, from any app or straight to the API): refused with 'email_signup_closed', EXCEPT a
--     sign-up carrying the vault's current, unexpired capture code (raw_user_meta_data.vault_capture, sha256-checked against
--     hasa_vault_config.capture_token_hash): confirmed as before, and the code is removed from the stored metadata.
--   * Google and any other provider: confirmed as before (Google has already verified the address).
-- Existing accounts are untouched: the 10 password-only accounts can still sign in and reset their password; with a Gmail address
-- they can also use Continue with Google, which Supabase links to the same account.
-- Side effects: Chainage email sign-ups stop too (Earl no longer uses Chainage). Users added by hand in the Supabase dashboard
-- (Add user / Invite) are refused as well; to add one, temporarily restore the old body below.
-- Additive (create or replace, no drop, no row changes).
-- Undo (back to Chainage's original):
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
  if coalesce(new.raw_app_meta_data->>'provider', 'email') = 'email' then
    v_token := new.raw_user_meta_data->>'vault_capture';
    if v_token is not null and length(v_token) between 32 and 128 and exists (
         select 1 from public.hasa_vault_config c
          where c.id = 1 and c.capture_expires_at > now()
            and c.capture_token_hash = encode(sha256(convert_to(v_token, 'UTF8')), 'hex')) then
      new.raw_user_meta_data := new.raw_user_meta_data - 'vault_capture';   -- never store the code
      if new.email_confirmed_at is null then new.email_confirmed_at := now(); end if;
      return new;   -- a vault test account
    end if;
    raise exception 'email_signup_closed' using hint = 'New Hasa accounts use Continue with Google.';
  end if;
  if new.email_confirmed_at is null then
    new.email_confirmed_at := now();
  end if;
  return new;
end;
$function$;
