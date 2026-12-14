-- Dry run for 0015_hasa_email_verification.sql. Run AFTER the migration text in the same transaction. Ends with an exception → rollback.
do $t$
declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); d uuid := gen_random_uuid(); e uuid := gen_random_uuid();
        tok text := repeat('ab', 32); r record; pass int := 0; fail int := 0; failed text := ''; had_vault boolean;
begin
  -- a vault with an open capture code (reuse the live one if present, else a throwaway one)
  had_vault := exists (select 1 from public.hasa_vault_config where id = 1);
  if had_vault then
    update public.hasa_vault_config set capture_token_hash = encode(sha256(convert_to(tok, 'UTF8')), 'hex'), capture_expires_at = now() + interval '1 hour' where id = 1;
  else
    insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (e, 'dryrun.vaultowner@example.com', '{"app":"hasa"}', '{"provider":"email"}');
    insert into public.hasa_profiles (id, email, platform_role) values (e, 'dryrun.vaultowner@example.com', 'admin');
    insert into public.hasa_vault_config (id, owner_id, public_key, enc_private_key, salt, iv, iterations, capture_token_hash, capture_expires_at)
    values (1, e, repeat('k', 120), repeat('p', 120), repeat('s', 16), repeat('i', 12), 600000, encode(sha256(convert_to(tok, 'UTF8')), 'hex'), now() + interval '1 hour');
  end if;
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
    (a, 'dryrun.hasa@example.com', '{"app":"hasa","first_name":"A"}', '{"provider":"email"}'),
    (b, 'dryrun.chainage@example.com', '{"first_name":"B"}', '{"provider":"email"}'),
    (c, 'dryrun.vaulttest@example.com', jsonb_build_object('app', 'hasa', 'vault_capture', tok), '{"provider":"email"}'),
    (d, 'dryrun.badcode@example.com', jsonb_build_object('app', 'hasa', 'vault_capture', repeat('cd', 32)), '{"provider":"email"}');
  -- 1. plain Hasa email sign-up waits for the link
  if (select email_confirmed_at from auth.users where id = a) is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' hasa_autoconfirmed'; end if;
  -- 2. Chainage sign-up still auto-confirmed
  if (select email_confirmed_at from auth.users where id = b) is not null then pass := pass + 1; else fail := fail + 1; failed := failed || ' chainage_not_confirmed'; end if;
  -- 3. vault test account confirmed, code not stored
  select email_confirmed_at, raw_user_meta_data into r from auth.users where id = c;
  if r.email_confirmed_at is not null and not (r.raw_user_meta_data ? 'vault_capture') and r.raw_user_meta_data->>'app' = 'hasa' then pass := pass + 1; else fail := fail + 1; failed := failed || ' vault ' || row(r)::text; end if;
  -- 4. wrong code: not confirmed, code not stored
  select email_confirmed_at, raw_user_meta_data into r from auth.users where id = d;
  if r.email_confirmed_at is null and not (r.raw_user_meta_data ? 'vault_capture') then pass := pass + 1; else fail := fail + 1; failed := failed || ' badcode'; end if;
  -- 5. Google sign-up (no app metadata, provider google) still confirmed
  insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values (gen_random_uuid(), 'dryrun.g@example.com', '{"full_name":"G"}', '{"provider":"google"}');
  if (select email_confirmed_at from auth.users where email = 'dryrun.g@example.com') is not null then pass := pass + 1; else fail := fail + 1; failed := failed || ' google'; end if;
  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
