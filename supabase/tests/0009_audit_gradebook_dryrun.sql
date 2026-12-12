-- Dry run for 0009_hasa_audit_gradebook.sql (schema version: 0009). Run AFTER the migration text in the same transaction.
-- Uses ME 322L and a fake student; ends with an exception so everything rolls back.
-- Last run 2026-12-13 against the live schema: TESTS: 7 passed, 0 failed (rolled back; no test users or triggers left).
do $t$
declare
  v_admin uuid := (select id from public.hasa_profiles where platform_role = 'admin' order by created_at limit 1);
  v_course uuid := (select id from public.hasa_courses where code = 'ME 322L' order by created_at limit 1);
  v_stu uuid := gen_random_uuid(); v_comp text; v_comp2 text; v_lesson uuid; v_quiz uuid; t0 bigint; n int; d jsonb;
  pass int := 0; fail int := 0; failed text := '';
begin
  select coalesce(max(id), 0) into t0 from public.hasa_audit_log;
  select g.c->>'id' into v_comp from public.hasa_courses co, lateral (select c from jsonb_array_elements(co.grading->'terms') t, jsonb_array_elements(t->'components') c limit 1) g where co.id = v_course;
  select g.c->>'id' into v_comp2 from public.hasa_courses co, lateral (select c from jsonb_array_elements(co.grading->'terms') t, jsonb_array_elements(t->'components') c offset 1 limit 1) g where co.id = v_course;
  select id into v_lesson from public.hasa_lessons where course_id = v_course order by position limit 1 offset 2;
  if v_comp is null or v_comp2 is null then raise exception 'grading ids missing'; end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_stu, 'authenticated', 'authenticated', 'dryrun.gradestudent@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', '');
  insert into public.hasa_profiles (id, email, full_name, platform_role) values (v_stu, 'dryrun.gradestudent@example.com', 'Dry Grade Student', 'student');
  insert into public.hasa_enrollments (course_id, user_id, status) values (v_course, v_stu, 'active');

  -- teacher enters, changes and removes a manual mark; points a quiz at a component
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_grades (course_id, user_id, component_id, score, note) values (v_course, v_stu, v_comp, 85, 'board work');
  update public.hasa_grades set score = 92, note = 'rechecked' where course_id = v_course and user_id = v_stu and component_id = v_comp;
  update public.hasa_grades set note = 'rechecked' where course_id = v_course and user_id = v_stu and component_id = v_comp;   -- no change: not logged
  delete from public.hasa_grades where course_id = v_course and user_id = v_stu and component_id = v_comp;
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, component_id) values (v_course, 'Gradebook audit quiz', v_lesson, v_lesson, v_comp) returning id into v_quiz;
  update public.hasa_quizzes set component_id = v_comp2 where id = v_quiz;
  execute 'reset role';

  select count(*) into n from public.hasa_audit_log where id > t0 and entity = 'grade' and entity_id = v_stu and actor = v_admin;
  if n = 3 then pass := pass + 1; else fail := fail + 1; failed := failed || ' grade_entries=' || n; end if;
  select detail into d from public.hasa_audit_log where id > t0 and action = 'grade_changed' and entity_id = v_stu;
  if (d->>'from')::numeric = 85 and (d->>'to')::numeric = 92 and d->>'old_note' = 'board work' and d->>'component' like '% · %'
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' grade_change_detail=' || coalesce(d::text, 'null'); end if;
  if exists (select 1 from public.hasa_audit_log where id > t0 and action = 'grade_removed' and (detail->>'from')::numeric = 92) then pass := pass + 1; else fail := fail + 1; failed := failed || ' removal_detail'; end if;
  if (select detail->'changes'->'component_id'->>'to' from public.hasa_audit_log where id > t0 and entity_id = v_quiz and action = 'quiz_changed') = v_comp2
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' quiz_component_not_logged'; end if;
  if (select detail->>'counts_toward' like '% · %' from public.hasa_audit_log where id > t0 and entity_id = v_quiz and action = 'quiz_created') then pass := pass + 1; else fail := fail + 1; failed := failed || ' quiz_created_counts_toward'; end if;

  -- student can't see grade log entries; grants tidy
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_audit_log;
  execute 'reset role';
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_reads_log'; end if;
  if not has_table_privilege('authenticated', 'public.hasa_grades', 'truncate') and has_table_privilege('authenticated', 'public.hasa_grades', 'update')
     and not has_function_privilege('authenticated', 'public.hasa_audit_grades()', 'execute') and not has_function_privilege('anon', 'public.hasa_component_name(uuid,text)', 'execute')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' grants'; end if;

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
