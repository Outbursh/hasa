-- Dry run for 0002_hasa_vault.sql (schema version: 0002, secret-key capture via QR/link). Run AFTER the migration text
-- in the same transaction. Ends with a deliberate exception so EVERYTHING (migration, fake users, rows) rolls back.
-- Prints one line: TESTS: N passed, M failed (+ names of failures). Last run 2026-12-12: 45 passed, 0 failed.
do $t$
declare
  v_admin uuid := (select id from public.hasa_profiles where platform_role = 'admin' order by created_at limit 1);
  v_t1 uuid := gen_random_uuid();
  v_rnd uuid := gen_random_uuid();
  v_old uuid := gen_random_uuid();
  v_t2 uuid := gen_random_uuid();
  v_t3 uuid := gen_random_uuid();
  v_tok text := repeat('a', 43);
  v_hash text := encode(sha256(convert_to(repeat('a', 43), 'UTF8')), 'hex');
  P text[] := array['sotoearl+*@gmail.com','teacher*@soto.io'];
  pass int := 0; fail int := 0; failed text := '';
  ok boolean; n int; j jsonb;
begin
  if public.hasa_vault_email_ok('sotoearl+t1@gmail.com', P) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_match'; end if;
  if public.hasa_vault_email_ok('Teacher7@SOTO.io', P) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_second_format_case'; end if;
  if not public.hasa_vault_email_ok('sotoearl@gmail.com', P) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_base_itself'; end if;
  if not public.hasa_vault_email_ok('sotoearl+@gmail.com', P) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_empty_tag'; end if;
  if not public.hasa_vault_email_ok('juan+t1@gmail.com', P) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_other_local'; end if;
  if not public.hasa_vault_email_ok('sotoearl+t1@yahoo.com', P) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_other_domain'; end if;
  if not public.hasa_vault_email_ok('xsotoearl+t1@gmail.com', P) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_prefix_trick'; end if;
  if public.hasa_vault_email_ok('sotoearl_t1@gmail.com', array['sotoearl_*@gmail.com']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' underscore_literal_ok'; end if;
  if not public.hasa_vault_email_ok('sotoearlxt1@gmail.com', array['sotoearl_*@gmail.com']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' underscore_not_wildcard'; end if;
  if public.hasa_vault_pattern_ok('sotoearl+*@gmail.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_ok_normal'; end if;
  if not public.hasa_vault_pattern_ok('*@gmail.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_rejects_everyone'; end if;
  if not public.hasa_vault_pattern_ok('ab*@gmail.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_rejects_two_fixed'; end if;
  if not public.hasa_vault_pattern_ok('sotoearl+*@*.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_rejects_wild_domain'; end if;
  if not public.hasa_vault_pattern_ok('SotoEarl+*@gmail.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_rejects_uppercase'; end if;
  if public.hasa_vault_patterns_ok('{}'::text[]) then pass := pass + 1; else fail := fail + 1; failed := failed || ' patterns_empty_ok'; end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values
    ('00000000-0000-0000-0000-000000000000', v_t1, 'authenticated', 'authenticated', 'sotoearl+dryrun1@gmail.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''),
    ('00000000-0000-0000-0000-000000000000', v_rnd, 'authenticated', 'authenticated', 'dryrun.random8813@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''),
    ('00000000-0000-0000-0000-000000000000', v_old, 'authenticated', 'authenticated', 'dryrun.old@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now() - interval '1 day', now(), '', '', '', ''),
    ('00000000-0000-0000-0000-000000000000', v_t2, 'authenticated', 'authenticated', 'dryrun.filtered@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''),
    ('00000000-0000-0000-0000-000000000000', v_t3, 'authenticated', 'authenticated', 'dryrun.expired@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', '');
  insert into public.hasa_profiles (id, email, platform_role) values
    (v_t1, 'sotoearl+dryrun1@gmail.com', 'student'), (v_rnd, 'dryrun.random8813@example.com', 'student'),
    (v_old, 'dryrun.old@example.com', 'student'), (v_t2, 'dryrun.filtered@example.com', 'student'), (v_t3, 'dryrun.expired@example.com', 'student');

  -- before a vault exists
  execute 'set local role anon';
  j := public.hasa_vault_capture_info(v_tok);
  if j is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' info_without_vault'; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(v_tok, repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_without_vault'; end if;
  begin
    insert into public.hasa_vault_config (owner_id, public_key, enc_private_key, salt, iv, iterations) values (v_t1, repeat('p', 300), repeat('e', 1200), repeat('s', 24), repeat('v', 16), 600000);
    fail := fail + 1; failed := failed || ' student_created_vault';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- admin creates the vault and turns capture on (any email)
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.hasa_vault_config (owner_id, public_key, enc_private_key, salt, iv, iterations, capture_token_hash, capture_expires_at)
    values (v_admin, repeat('p', 300), repeat('e', 1200), repeat('s', 24), repeat('v', 16), 600000, v_hash, now() + interval '2 hours');
    pass := pass + 1;
  exception when others then fail := fail + 1; failed := failed || ' admin_create_vault(' || sqlerrm || ')'; end;
  begin
    update public.hasa_vault_config set capture_patterns = array['*@gmail.com'] where id = 1;
    fail := fail + 1; failed := failed || ' unsafe_format_saved';
  exception when others then pass := pass + 1; end;
  begin
    update public.hasa_vault_config set capture_expires_at = now() + interval '5 hours' where id = 1;
    fail := fail + 1; failed := failed || ' long_capture_window_saved';
  exception when others then pass := pass + 1; end;
  begin
    insert into public.hasa_vault_entries (user_id, email, wrapped_key, iv, ciphertext) values (v_rnd, 'x', 'k', 'i', 'c');
    fail := fail + 1; failed := failed || ' direct_insert_allowed';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- a device that scanned the QR (signed out) gets the public key only with the right key
  execute 'set local role anon';
  j := public.hasa_vault_capture_info(v_tok);
  if j ? 'public_key' and j->>'public_key' = repeat('p', 300) then pass := pass + 1; else fail := fail + 1; failed := failed || ' info_right_key'; end if;
  j := public.hasa_vault_capture_info(repeat('b', 43));
  if j is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' info_wrong_key'; end if;
  begin
    perform 1 from public.hasa_vault_config;
    get diagnostics n = row_count;
    if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' anon_sees_config'; end if;
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- new account: wrong key refused, right key saved once, sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(repeat('b', 43), repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' wrong_key_accepted'; end if;
  ok := public.hasa_vault_capture(v_tok, repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_right_key'; end if;
  ok := public.hasa_vault_capture(v_tok, repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_twice'; end if;
  select count(*) into n from public.hasa_vault_entries;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' test_user_sees_entries'; end if;
  select count(*) into n from public.hasa_vault_config;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' test_user_sees_config'; end if;
  begin
    ok := public.hasa_vault_capture(v_tok, repeat('k', 3000), repeat('i', 16), repeat('c', 300));
    fail := fail + 1; failed := failed || ' oversized_payload_accepted';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- random email saved too (no formats set)
  perform set_config('request.jwt.claims', json_build_object('sub', v_rnd, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(v_tok, repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_random_email'; end if;
  begin
    perform public.hasa_vault_delete_account(v_t1);
    fail := fail + 1; failed := failed || ' non_admin_can_delete';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- existing (old) account never saved
  perform set_config('request.jwt.claims', json_build_object('sub', v_old, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(v_tok, repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_old_account'; end if;
  execute 'reset role';

  -- formats narrow capture when set
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.hasa_vault_config set capture_patterns = array['sotoearl+*@gmail.com'] where id = 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_t2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(v_tok, repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' format_filter_ignored'; end if;
  execute 'reset role';

  -- expired key: nothing saved, no info
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.hasa_vault_config set capture_patterns = '{}', capture_expires_at = now() - interval '1 minute' where id = 1;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_t3, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(v_tok, repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' expired_key_accepted'; end if;
  execute 'reset role';
  execute 'set local role anon';
  j := public.hasa_vault_capture_info(v_tok);
  if j is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' info_after_expiry'; end if;
  begin
    select count(*) into n from public.hasa_vault_entries;
    if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' anon_sees_entries'; end if;
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- admin: 2 entries; can't delete non-vault accounts or self; deletes a vault test account
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_vault_entries;
  if n = 2 then pass := pass + 1; else fail := fail + 1; failed := failed || ' admin_entry_count=' || n; end if;
  begin
    perform public.hasa_vault_delete_account(v_old);
    fail := fail + 1; failed := failed || ' deleted_non_vault_account';
  exception when others then pass := pass + 1; end;
  begin
    perform public.hasa_vault_delete_account(v_admin);
    fail := fail + 1; failed := failed || ' deleted_self';
  exception when others then pass := pass + 1; end;
  begin
    perform public.hasa_vault_delete_account(v_rnd);
    pass := pass + 1;
  exception when others then fail := fail + 1; failed := failed || ' delete_test_account(' || sqlerrm || ')'; end;
  execute 'reset role';
  if not exists (select 1 from auth.users where id = v_rnd) then pass := pass + 1; else fail := fail + 1; failed := failed || ' test_user_still_exists'; end if;
  if exists (select 1 from auth.users where id = v_old) then pass := pass + 1; else fail := fail + 1; failed := failed || ' other_user_gone'; end if;
  if not exists (select 1 from public.hasa_vault_entries where user_id = v_rnd) then pass := pass + 1; else fail := fail + 1; failed := failed || ' entry_left_behind'; end if;

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
