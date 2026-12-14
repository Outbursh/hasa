-- Dry run for 0014_hasa_names_upper.sql (+ the backfill). Run AFTER the migration text in the same transaction. Ends with an exception → rollback.
do $t$
declare v uuid := gen_random_uuid(); r record; pass int := 0; fail int := 0; failed text := '';
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v, 'authenticated', 'authenticated', 'dryrun.upper@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', '');
  insert into public.hasa_profiles (id, email, first_name, last_name, full_name) values (v, 'dryrun.upper@example.com', '  Juan ', 'dela Cruz', 'Juan dela Cruz');
  select first_name, last_name, full_name into r from public.hasa_profiles where id = v;
  if r.first_name = 'JUAN' and r.last_name = 'DELA CRUZ' and r.full_name = 'JUAN DELA CRUZ' then pass := pass + 1; else fail := fail + 1; failed := failed || ' insert ' || row(r)::text; end if;
  -- the student edits their own name through the API
  perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.hasa_profiles set first_name = 'María Ñora', last_name = 'Santos', full_name = 'María Ñora Santos' where id = v;
  execute 'reset role';
  select first_name, last_name, full_name into r from public.hasa_profiles where id = v;
  if r.first_name = 'MARÍA ÑORA' and r.last_name = 'SANTOS' and r.full_name = 'MARÍA ÑORA SANTOS' then pass := pass + 1; else fail := fail + 1; failed := failed || ' update ' || row(r)::text; end if;
  -- blank becomes empty (null)
  update public.hasa_profiles set last_name = '   ' where id = v;
  if (select last_name from public.hasa_profiles where id = v) is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' blank'; end if;
  -- backfill converts every existing profile
  update public.hasa_profiles set first_name = first_name, last_name = last_name, full_name = full_name
   where first_name is distinct from upper(btrim(first_name)) or last_name is distinct from upper(btrim(last_name)) or full_name is distinct from upper(btrim(full_name));
  if not exists (select 1 from public.hasa_profiles where first_name is distinct from upper(btrim(first_name)) or last_name is distinct from upper(btrim(last_name)) or full_name is distinct from upper(btrim(full_name)))
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' backfill'; end if;
  if not has_function_privilege('authenticated', 'public.hasa_names_upper()', 'execute') then pass := pass + 1; else fail := fail + 1; failed := failed || ' grants'; end if;
  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
