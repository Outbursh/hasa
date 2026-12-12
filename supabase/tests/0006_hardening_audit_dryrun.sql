-- Dry run for 0006_hasa_hardening_audit.sql (schema version: 0006). Run AFTER the migration text in the same transaction.
-- Last run 2026-12-13 against the live schema: TESTS: 24 passed, 0 failed (rolled back). The 0003 quiz test also re-run on top of 0006: 25/0.
-- Makes fake users (a Chainage admin, a student, a second teacher with their own course); ends with an exception so everything rolls back.
do $t$
declare
  v_admin uuid := (select id from public.hasa_profiles where platform_role = 'admin' order by created_at limit 1);
  v_course uuid := (select id from public.hasa_courses where code = 'ME 322L' order by created_at limit 1);
  v_code text; v_cadmin uuid := gen_random_uuid(); v_stu uuid := gen_random_uuid(); v_t2 uuid := gen_random_uuid();
  v_c2 uuid; v_quiz uuid; v_lesson uuid; p public.hasa_profiles; n int; t0 bigint; g jsonb;
  pass int := 0; fail int := 0; failed text := '';
begin
  select coalesce(max(id), 0) into t0 from public.hasa_audit_log;
  select join_code, grading into v_code, g from public.hasa_courses where id = v_course;
  select id into v_lesson from public.hasa_lessons where course_id = v_course order by position limit 1 offset 2;
  -- a Chainage-side admin (profiles.role = admin) who has never opened Hasa
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_cadmin, 'authenticated', 'authenticated', 'dryrun.chainadmin@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''),
         ('00000000-0000-0000-0000-000000000000', v_stu, 'authenticated', 'authenticated', 'dryrun.auditstudent@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''),
         ('00000000-0000-0000-0000-000000000000', v_t2, 'authenticated', 'authenticated', 'dryrun.teacher2@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', '');
  insert into public.hasa_profiles (id, email, full_name, platform_role) values (v_stu, 'dryrun.auditstudent@example.com', 'Dry Student', 'student'), (v_t2, 'dryrun.teacher2@example.com', 'Dry Teacher', 'student');
  update public.profiles set role = 'admin' where id = v_cadmin;
  if found then pass := pass + 1; else fail := fail + 1; failed := failed || ' chainage_profile_missing'; end if;

  -- 1. Chainage admin opens Hasa -> student, not admin
  perform set_config('request.jwt.claims', json_build_object('sub', v_cadmin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  p := public.hasa_ensure_profile();
  execute 'reset role';
  if p.platform_role = 'student' then pass := pass + 1; else fail := fail + 1; failed := failed || ' chainage_admin_became_' || p.platform_role; end if;

  -- 3. signed-out visitors: no table access, no helpers; capture-info kept; touch has search_path
  if not has_table_privilege('anon', 'public.hasa_courses', 'select') and not has_table_privilege('anon', 'public.hasa_profiles', 'select')
     and not has_table_privilege('anon', 'public.hasa_enrollments', 'insert') and not has_table_privilege('anon', 'public.hasa_audit_log', 'select')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' anon_table_access'; end if;
  if not has_function_privilege('anon', 'public.hasa_is_admin()', 'execute') and not has_function_privilege('anon', 'public.hasa_is_teacher_of(uuid)', 'execute')
     and not has_function_privilege('anon', 'public.hasa_preview_course(text)', 'execute') and not has_function_privilege('anon', 'public.hasa_request_teacher(text,text,text)', 'execute')
     and not has_function_privilege('anon', 'public.hasa_ensure_profile()', 'execute')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' anon_helpers'; end if;
  if has_function_privilege('anon', 'public.hasa_vault_capture_info(text)', 'execute') then pass := pass + 1; else fail := fail + 1; failed := failed || ' capture_info_lost'; end if;
  if has_function_privilege('authenticated', 'public.hasa_is_member_of(uuid)', 'execute') and has_function_privilege('authenticated', 'public.hasa_join_course(text,uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.hasa_audit_write(uuid,text,uuid,text,jsonb)', 'execute')
     and not has_function_privilege('authenticated', 'public.hasa_guard_role()', 'execute')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' authenticated_grants'; end if;
  if exists (select 1 from pg_proc where oid = 'public.hasa_touch()'::regprocedure and proconfig::text like '%search_path=public%') then pass := pass + 1; else fail := fail + 1; failed := failed || ' touch_search_path'; end if;
  begin
    execute 'set local role anon';
    perform count(*) from public.hasa_courses;
    execute 'reset role';
    fail := fail + 1; failed := failed || ' anon_read_courses';
  exception when insufficient_privilege then execute 'reset role'; pass := pass + 1; end;

  -- 2. change log
  -- student joins -> join_requested (actor = student)
  update public.hasa_courses set join_open = true, join_approval = true where id = v_course;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.hasa_join_course(v_code, null);
  execute 'reset role';
  if exists (select 1 from public.hasa_audit_log where id > t0 and course_id = v_course and entity_id = v_stu and action = 'join_requested' and actor = v_stu)
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' no_join_requested'; end if;

  -- teacher accepts, changes grading, makes a quiz, grants a make-up, edits a key, removes the student
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.hasa_enrollments set status = 'active' where course_id = v_course and user_id = v_stu;
  update public.hasa_courses set grading = jsonb_set(g, '{final_mode}', '"average"') || '{"note":"dry run"}'::jsonb where id = v_course;
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, published) values (v_course, 'Audit quiz', v_lesson, v_lesson, true) returning id into v_quiz;
  update public.hasa_quizzes set max_attempts = 2 where id = v_quiz;
  insert into public.hasa_quiz_grants (quiz_id, user_id, extra_attempts) values (v_quiz, v_stu, 1);
  update public.hasa_questions set points = 2 where id = (select id from public.hasa_questions where course_id = v_course order by created_at limit 1);
  execute 'reset role';
  select count(*) into n from public.hasa_audit_log where id > t0 and course_id = v_course and actor = v_admin
    and action in ('join_accepted', 'grading_changed', 'quiz_created', 'quiz_changed', 'makeup_granted', 'question_changed');
  if n = 6 then pass := pass + 1; else fail := fail + 1; failed := failed || ' teacher_actions_logged=' || n; end if;
  if (select detail->'changes'->'max_attempts'->>'to' from public.hasa_audit_log where id > t0 and entity_id = v_quiz and action = 'quiz_changed') = '2'
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' quiz_change_detail'; end if;
  if (select actor_name is not null from public.hasa_audit_log where id > t0 and action = 'join_accepted' and entity_id = v_stu)
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' no_actor_name'; end if;

  -- admin changes a role -> logged without a course (admin-only entry)
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.hasa_profiles set platform_role = 'teacher' where id = v_t2;
  execute 'reset role';
  if exists (select 1 from public.hasa_audit_log where id > t0 and entity_id = v_t2 and action = 'role_changed' and detail->>'to' = 'teacher' and actor = v_admin)
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' role_change_not_logged'; end if;

  -- teacher 2 makes a course; can read only that course's entries
  perform set_config('request.jwt.claims', json_build_object('sub', v_t2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    insert into public.hasa_courses (code, title) values ('DRY 101', 'Dry run course') returning id into v_c2;   -- what the app does
    pass := pass + 1;
  exception when others then fail := fail + 1; failed := failed || ' teacher_cannot_create_course(' || sqlerrm || ')';
    execute 'reset role'; raise exception 'TESTS: % passed, % failed.%', pass, fail, failed; end;
  update public.hasa_courses set join_approval = false where id = v_c2;
  select count(*) into n from public.hasa_audit_log where course_id = v_course;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' other_teacher_reads_log'; end if;
  select count(*) into n from public.hasa_audit_log where course_id = v_c2;
  if n >= 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' own_course_log_hidden'; end if;
  select count(*) into n from public.hasa_audit_log where course_id is null;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' teacher_reads_admin_entries'; end if;
  execute 'reset role';

  -- student can't read, write, edit or delete the log
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_audit_log;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_reads_log'; end if;
  begin insert into public.hasa_audit_log (entity, action) values ('x', 'forged'); fail := fail + 1; failed := failed || ' student_wrote_log';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- even the admin can't edit or delete entries through the app
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin update public.hasa_audit_log set action = 'edited' where id > t0; fail := fail + 1; failed := failed || ' admin_edited_log';
  exception when others then pass := pass + 1; end;
  begin delete from public.hasa_audit_log where id > t0; fail := fail + 1; failed := failed || ' admin_deleted_log';
  exception when others then pass := pass + 1; end;
  select count(*) into n from public.hasa_audit_log where id > t0;
  if n = 9 then pass := pass + 1; else fail := fail + 1; failed := failed || ' admin_sees=' || n; end if;   -- 9 changes made above
  -- signed-in teacher flow still works after the grant changes
  select count(*) into n from public.hasa_lessons where course_id = v_course;
  if n >= 6 then pass := pass + 1; else fail := fail + 1; failed := failed || ' teacher_lessons=' || n; end if;
  execute 'reset role';

  -- removing the student is logged
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  delete from public.hasa_enrollments where course_id = v_course and user_id = v_stu;
  execute 'reset role';
  if exists (select 1 from public.hasa_audit_log where id > t0 and action = 'enrollment_removed' and entity_id = v_stu) then pass := pass + 1; else fail := fail + 1; failed := failed || ' removal_not_logged'; end if;

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
