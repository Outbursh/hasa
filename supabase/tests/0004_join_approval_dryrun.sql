-- Dry run for 0004_hasa_join_approval.sql (schema version: 0004). Run AFTER the migration text in the same transaction.
-- Uses the ME 322L course; makes a fake student; ends with an exception so everything rolls back.
-- Last run 2026-12-12: TESTS: 12 passed, 0 failed.
do $t$
declare
  v_admin uuid := (select id from public.hasa_profiles where platform_role = 'admin' order by created_at limit 1);
  v_course uuid := (select id from public.hasa_courses where code = 'ME 322L' order by created_at limit 1);
  v_code text; v_stu uuid := gen_random_uuid(); n int; st text; j jsonb;
  pass int := 0; fail int := 0; failed text := '';
begin
  select join_code into v_code from public.hasa_courses where id = v_course;
  update public.hasa_courses set join_open = true, join_approval = true where id = v_course;
  update public.hasa_weeks set published = true where course_id = v_course and number = 1;
  update public.hasa_lessons set published = true where course_id = v_course and position = 1;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_stu, 'authenticated', 'authenticated', 'dryrun.joiner@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', '');

  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.hasa_join_course(v_code, null);
  select status into st from public.hasa_enrollments where course_id = v_course and user_id = v_stu;
  if st = 'pending' then pass := pass + 1; else fail := fail + 1; failed := failed || ' join_not_pending=' || coalesce(st, 'null'); end if;
  if not public.hasa_is_member_of(v_course) then pass := pass + 1; else fail := fail + 1; failed := failed || ' pending_is_member'; end if;
  select count(*) into n from public.hasa_lessons where course_id = v_course;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' pending_sees_lessons'; end if;
  select count(*) into n from public.hasa_courses where id = v_course;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' pending_sees_course'; end if;
  j := public.hasa_my_join_requests();
  if jsonb_array_length(j) = 1 and j->0->>'status' = 'pending' and j->0->>'code' = 'ME 322L' then pass := pass + 1; else fail := fail + 1; failed := failed || ' my_requests=' || j::text; end if;
  begin
    update public.hasa_enrollments set status = 'active' where course_id = v_course and user_id = v_stu;
    get diagnostics n = row_count;
    if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_self_approved'; end if;
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- teacher approves
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.hasa_enrollments set status = 'active' where course_id = v_course and user_id = v_stu;
  execute 'reset role';
  if (select decided_by = v_admin and decided_at is not null from public.hasa_enrollments where course_id = v_course and user_id = v_stu) then pass := pass + 1; else fail := fail + 1; failed := failed || ' decision_not_recorded'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_lessons where course_id = v_course;
  if n >= 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' approved_sees_no_lessons'; end if;
  perform public.hasa_join_course(v_code, null);   -- joining again while active stays active
  select status into st from public.hasa_enrollments where course_id = v_course and user_id = v_stu;
  if st = 'active' then pass := pass + 1; else fail := fail + 1; failed := failed || ' rejoin_demoted=' || st; end if;
  execute 'reset role';

  -- declined, then rejoin -> pending again
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.hasa_enrollments set status = 'declined' where course_id = v_course and user_id = v_stu;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if jsonb_array_length(public.hasa_my_join_requests()) = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' declined_not_listed'; end if;
  perform public.hasa_join_course(v_code, null);
  select status into st from public.hasa_enrollments where course_id = v_course and user_id = v_stu;
  if st = 'pending' then pass := pass + 1; else fail := fail + 1; failed := failed || ' rejoin_after_decline=' || st; end if;
  execute 'reset role';

  -- approval off: joining is immediate
  update public.hasa_courses set join_approval = false where id = v_course;
  update public.hasa_enrollments set status = 'dropped' where course_id = v_course and user_id = v_stu;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.hasa_join_course(v_code, null);
  select status into st from public.hasa_enrollments where course_id = v_course and user_id = v_stu;
  if st = 'active' then pass := pass + 1; else fail := fail + 1; failed := failed || ' open_join_not_active=' || st; end if;
  execute 'reset role';

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
