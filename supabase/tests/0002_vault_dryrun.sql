-- Dry run for 0002_hasa_vault.sql (schema version: 0002). Run AFTER the migration text in the same transaction.
-- Ends with a deliberate exception so EVERYTHING (migration, fake users, rows) rolls back.
-- Prints one line: TESTS: N passed, M failed (+ names of failures). Last run 2026-12-12: 36 passed, 0 failed.
do $t$
declare
  v_admin uuid := (select id from public.hasa_profiles where platform_role = 'admin' order by created_at limit 1);
  v_t1 uuid := gen_random_uuid();      -- matching pattern, new
  v_other uuid := gen_random_uuid();   -- real-looking student email, new
  v_old uuid := gen_random_uuid();     -- matching pattern, created yesterday
  pass int := 0; fail int := 0; failed text := '';
  ok boolean; n int; msg text;
begin

  -- pattern function
  if public.hasa_vault_email_ok('sotoearl+t1@gmail.com', array['sotoearl+*@gmail.com','teacher*@soto.io']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_match'; end if;
  if public.hasa_vault_email_ok('Teacher7@SOTO.io', array['sotoearl+*@gmail.com','teacher*@soto.io']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_second_format_case'; end if;
  if not public.hasa_vault_email_ok('sotoearl@gmail.com', array['sotoearl+*@gmail.com','teacher*@soto.io']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_base_itself'; end if;
  if not public.hasa_vault_email_ok('sotoearl+@gmail.com', array['sotoearl+*@gmail.com','teacher*@soto.io']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_empty_tag'; end if;
  if not public.hasa_vault_email_ok('juan+t1@gmail.com', array['sotoearl+*@gmail.com','teacher*@soto.io']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_other_local'; end if;
  if not public.hasa_vault_email_ok('sotoearl+t1@yahoo.com', array['sotoearl+*@gmail.com','teacher*@soto.io']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_other_domain'; end if;
  if not public.hasa_vault_email_ok('xsotoearl+t1@gmail.com', array['sotoearl+*@gmail.com','teacher*@soto.io']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' email_ok_prefix_trick'; end if;
  if public.hasa_vault_email_ok('sotoearl_t1@gmail.com', array['sotoearl_*@gmail.com']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' underscore_literal_ok'; end if;
  if not public.hasa_vault_email_ok('sotoearlxt1@gmail.com', array['sotoearl_*@gmail.com']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' underscore_not_wildcard'; end if;
  if public.hasa_vault_pattern_ok('sotoearl+*@gmail.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_ok_normal'; end if;
  if not public.hasa_vault_pattern_ok('*@gmail.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_rejects_everyone'; end if;
  if not public.hasa_vault_pattern_ok('ab*@gmail.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_rejects_two_fixed'; end if;
  if not public.hasa_vault_pattern_ok('sotoearl+*@*.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_rejects_wild_domain'; end if;
  if not public.hasa_vault_pattern_ok('SotoEarl+*@gmail.com') then pass := pass + 1; else fail := fail + 1; failed := failed || ' pattern_rejects_uppercase'; end if;
  if not public.hasa_vault_patterns_ok(array['a1+*@x.com','a2+*@x.com','a3+*@x.com','a4+*@x.com','a5+*@x.com','a6+*@x.com','a7+*@x.com','a8+*@x.com','a9+*@x.com','a10+*@x.com','a11+*@x.com']) then pass := pass + 1; else fail := fail + 1; failed := failed || ' patterns_max_10'; end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values
    ('00000000-0000-0000-0000-000000000000', v_t1, 'authenticated', 'authenticated', 'sotoearl+dryrun1@gmail.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''),
    ('00000000-0000-0000-0000-000000000000', v_other, 'authenticated', 'authenticated', 'dryrun.student@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''),
    ('00000000-0000-0000-0000-000000000000', v_old, 'authenticated', 'authenticated', 'sotoearl+dryrunold@gmail.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now() - interval '1 day', now(), '', '', '', '');
  insert into public.hasa_profiles (id, email, platform_role) values (v_t1, 'sotoearl+dryrun1@gmail.com', 'student'), (v_other, 'dryrun.student@example.com', 'student'), (v_old, 'sotoearl+dryrunold@gmail.com', 'student');

  -- capture before any vault exists → false
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_without_vault'; end if;
  -- a non-admin cannot create the vault
  begin
    insert into public.hasa_vault_config (owner_id, public_key, enc_private_key, salt, iv, iterations, capture_patterns)
    values (v_t1, repeat('p', 300), repeat('e', 1200), repeat('s', 24), repeat('v', 16), 600000, array['sotoearl+*@gmail.com','teacher*@soto.io']);
    fail := fail + 1; failed := failed || ' student_created_vault';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- admin creates the vault
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.hasa_vault_config (owner_id, public_key, enc_private_key, salt, iv, iterations, capture_patterns)
    values (v_admin, repeat('p', 300), repeat('e', 1200), repeat('s', 24), repeat('v', 16), 600000, array['sotoearl+*@gmail.com','teacher*@soto.io']);
    pass := pass + 1;
  exception when others then fail := fail + 1; failed := failed || ' admin_create_vault(' || sqlerrm || ')'; end;
  -- admin cannot insert entries directly
  begin
    update public.hasa_vault_config set capture_patterns = array['*@gmail.com'] where id = 1;
    fail := fail + 1; failed := failed || ' unsafe_format_saved';
  exception when others then pass := pass + 1; end;
  begin
    insert into public.hasa_vault_entries (user_id, email, wrapped_key, iv, ciphertext) values (v_other, 'x', 'k', 'i', 'c');
    fail := fail + 1; failed := failed || ' direct_insert_allowed';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- matching new account captures once
  perform set_config('request.jwt.claims', json_build_object('sub', v_t1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_match'; end if;
  ok := public.hasa_vault_capture(repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_twice'; end if;
  select count(*) into n from public.hasa_vault_entries;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' test_user_sees_entries'; end if;
  select count(*) into n from public.hasa_vault_config;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' test_user_sees_config'; end if;
  begin
    ok := public.hasa_vault_capture(repeat('k', 3000), repeat('i', 16), repeat('c', 300));
    fail := fail + 1; failed := failed || ' oversized_payload_accepted';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- non-matching email is never captured
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_student_email'; end if;
  begin
    perform public.hasa_vault_delete_account(v_t1);
    fail := fail + 1; failed := failed || ' student_can_delete';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- matching but old account is not captured
  perform set_config('request.jwt.claims', json_build_object('sub', v_old, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  ok := public.hasa_vault_capture(repeat('k', 300), repeat('i', 16), repeat('c', 300));
  if ok = false then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_old_account'; end if;
  execute 'reset role';

  -- anon sees nothing
  execute 'set local role anon';
  begin
    select count(*) into n from public.hasa_vault_entries;
    if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' anon_sees_entries'; end if;
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- admin sees the entry, cannot delete non-vault or real accounts, can delete the test account
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_vault_entries;
  if n = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' admin_entry_count=' || n; end if;
  begin
    perform public.hasa_vault_delete_account(v_other);
    fail := fail + 1; failed := failed || ' deleted_non_vault_account';
  exception when others then pass := pass + 1; end;
  begin
    perform public.hasa_vault_delete_account(v_admin);
    fail := fail + 1; failed := failed || ' deleted_self';
  exception when others then pass := pass + 1; end;
  begin
    perform public.hasa_vault_delete_account(v_t1);
    pass := pass + 1;
  exception when others then fail := fail + 1; failed := failed || ' delete_test_account(' || sqlerrm || ')'; end;
  execute 'reset role';
  if not exists (select 1 from auth.users where id = v_t1) then pass := pass + 1; else fail := fail + 1; failed := failed || ' test_user_still_exists'; end if;
  if exists (select 1 from auth.users where id = v_other) then pass := pass + 1; else fail := fail + 1; failed := failed || ' other_user_gone'; end if;
  if not exists (select 1 from public.hasa_vault_entries where user_id = v_t1) then pass := pass + 1; else fail := fail + 1; failed := failed || ' entry_left_behind'; end if;

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
