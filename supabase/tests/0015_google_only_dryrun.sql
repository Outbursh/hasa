-- Dry run for 0015_hasa_google_only.sql. Run AFTER the migration text in the same transaction. Ends with an exception → rollback.
do $t$
declare tok text := repeat('ab', 32); r record; n int; pass int := 0; fail int := 0; failed text := '';
begin
  -- the vault's capture code is set to a known value for the test (the live vault row exists; everything is rolled back)
  update public.hasa_vault_config set capture_token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex'), capture_expires_at = now() + interval '1 hour' where id = 1;
  if not found then raise exception 'setup: no vault row'; end if;
  -- 1. Hasa email sign-up refused
  begin insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (gen_random_uuid(), 'dryrun.hasa@example.com', '{"app":"hasa"}', '{"provider":"email"}');
    fail := fail + 1; failed := failed || ' hasa_email_allowed';
  exception when raise_exception then if sqlerrm = 'email_signup_closed' then pass := pass + 1; else fail := fail + 1; failed := failed || ' msg=' || sqlerrm; end if; end;
  -- 2. email sign-up without the hasa marker (Chainage / straight to the API) refused too
  begin insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (gen_random_uuid(), 'dryrun.nomark@example.com', '{}', '{"provider":"email"}');
    fail := fail + 1; failed := failed || ' unmarked_email_allowed';
  exception when raise_exception then pass := pass + 1; end;
  -- 3. no app metadata at all (defaults to email) refused
  begin insert into auth.users (id, email) values (gen_random_uuid(), 'dryrun.bare@example.com');
    fail := fail + 1; failed := failed || ' bare_allowed';
  exception when raise_exception then pass := pass + 1; end;
  -- 4. wrong vault code refused
  begin insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (gen_random_uuid(), 'dryrun.bad@example.com', jsonb_build_object('app', 'hasa', 'vault_capture', repeat('cd', 32)), '{"provider":"email"}');
    fail := fail + 1; failed := failed || ' badcode_allowed';
  exception when raise_exception then pass := pass + 1; end;
  -- 5. vault test account allowed, confirmed, code not stored
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (gen_random_uuid(), 'dryrun.vaulttest@example.com', jsonb_build_object('app', 'hasa', 'vault_capture', tok), '{"provider":"email"}');
  select email_confirmed_at, raw_user_meta_data into r from auth.users where email = 'dryrun.vaulttest@example.com';
  if r.email_confirmed_at is not null and not (r.raw_user_meta_data ? 'vault_capture') then pass := pass + 1; else fail := fail + 1; failed := failed || ' vault'; end if;
  -- 6. expired vault code refused
  update public.hasa_vault_config set capture_expires_at = now() - interval '1 minute' where id = 1;
  begin insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (gen_random_uuid(), 'dryrun.expired@example.com', jsonb_build_object('app', 'hasa', 'vault_capture', tok), '{"provider":"email"}');
    fail := fail + 1; failed := failed || ' expired_allowed';
  exception when raise_exception then pass := pass + 1; end;
  -- 7. Google sign-up allowed and confirmed
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (gen_random_uuid(), 'dryrun.g@example.com', '{"full_name":"G"}', '{"provider":"google","providers":["google"]}');
  if (select email_confirmed_at from auth.users where email = 'dryrun.g@example.com') is not null then pass := pass + 1; else fail := fail + 1; failed := failed || ' google'; end if;
  -- 8. existing accounts untouched (updates don't fire the trigger)
  select count(*) into n from auth.users where email_confirmed_at is null and email not like 'dryrun.%';
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' unconfirmed_existing=' || n; end if;
  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
