-- Dry run for 0013_hasa_quiz_placement.sql. Run AFTER the migration text in the same transaction. Ends with an exception → rollback.
do $t$
declare
  v_t uuid := gen_random_uuid(); v_stu uuid := gen_random_uuid(); v_other uuid := gen_random_uuid();
  v_course uuid; v_c2 uuid; v_w1 uuid; v_w2 uuid; v_w3 uuid; v_wx uuid; v_l1 uuid; v_l2 uuid; v_l3 uuid; v_lx uuid; v_q uuid; v_q2 uuid;
  r record; n int;
  pass int := 0; fail int := 0; failed text := '';
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  select '00000000-0000-0000-0000-000000000000', x.id, 'authenticated', 'authenticated', x.e, '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''
  from (values (v_t, 'dryrun.qpteacher@example.com'), (v_stu, 'dryrun.qpstudent@example.com'), (v_other, 'dryrun.qpother@example.com')) as x(id, e);
  insert into public.hasa_profiles (id, email, full_name, platform_role) values
    (v_t, 'dryrun.qpteacher@example.com', 'QP Teacher', 'teacher'), (v_stu, 'dryrun.qpstudent@example.com', 'QP Student', 'student'),
    (v_other, 'dryrun.qpother@example.com', 'QP Other', 'teacher');
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_courses (code, title) values ('QP 1', 'Placement dry run') returning id into v_course;
  insert into public.hasa_weeks (course_id, number, published) values (v_course, 1, true) returning id into v_w1;
  insert into public.hasa_weeks (course_id, number, published) values (v_course, 2, true) returning id into v_w2;
  insert into public.hasa_weeks (course_id, number, published) values (v_course, 3, true) returning id into v_w3;
  insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published) values (v_w1, v_course, 0, 'L1', '[]', true) returning id into v_l1;
  insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published) values (v_w2, v_course, 0, 'L2', '[]', true) returning id into v_l2;
  insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published) values (v_w3, v_course, 0, 'L3', '[]', true) returning id into v_l3;

  -- 1. new quiz: week of its later lesson (given backwards too), position empty
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, max_attempts, published)
    values (v_course, 'Q', v_l2, v_l1, 5, 1, true) returning id into v_q;
  select week_id, position into r from public.hasa_quizzes where id = v_q;
  if r.week_id = v_w2 and r.position is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' default_week'; end if;
  -- 2. teacher places it: other week + position kept
  update public.hasa_quizzes set week_id = v_w1, position = 0 where id = v_q;
  select week_id, position into r from public.hasa_quizzes where id = v_q;
  if r.week_id = v_w1 and r.position = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' chosen_week'; end if;
  -- 3. position-only update keeps the week
  update public.hasa_quizzes set position = 3 where id = v_q;
  select week_id, position into r from public.hasa_quizzes where id = v_q;
  if r.week_id = v_w1 and r.position = 3 then pass := pass + 1; else fail := fail + 1; failed := failed || ' position_only'; end if;
  -- 4. range changed without choosing a week → follows the range, back to last
  update public.hasa_quizzes set end_lesson_id = v_l3 where id = v_q;
  select week_id, position into r from public.hasa_quizzes where id = v_q;
  if r.week_id = v_w3 and r.position is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' range_follow'; end if;
  -- 5. range and week changed together → the chosen week wins
  update public.hasa_quizzes set end_lesson_id = v_l2, week_id = v_w1 where id = v_q;
  if (select week_id from public.hasa_quizzes where id = v_q) = v_w1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' range_and_week'; end if;
  -- 6. a week from another course is refused
  execute 'reset role';
  insert into public.hasa_courses (code, title, owner_id) values ('QP 2', 'Other', v_other) returning id into v_c2;
  insert into public.hasa_weeks (course_id, number) values (v_c2, 1) returning id into v_wx;
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin update public.hasa_quizzes set week_id = v_wx where id = v_q; fail := fail + 1; failed := failed || ' foreign_week';
  exception when raise_exception then pass := pass + 1; end;
  -- 7. bad position refused
  begin update public.hasa_quizzes set position = -1 where id = v_q; fail := fail + 1; failed := failed || ' bad_position';
  exception when check_violation then pass := pass + 1; end;
  -- 8. deleting the chosen (empty of range lessons) week → back to the automatic week
  update public.hasa_quizzes set week_id = v_w3, position = 0 where id = v_q;
  delete from public.hasa_lessons where id = v_l3;
  delete from public.hasa_weeks where id = v_w3;
  select week_id, position into r from public.hasa_quizzes where id = v_q;
  if r.week_id = v_w2 and r.position is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' week_deleted ' || coalesce(r.week_id::text, 'null'); end if;
  execute 'reset role';

  -- 9. a student reads the placement of a published quiz, not of an unpublished one
  insert into public.hasa_enrollments (course_id, user_id, status) values (v_course, v_stu, 'active');
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, max_attempts, published)
    values (v_course, 'Draft quiz', v_l1, v_l1, 5, 1, false) returning id into v_q2;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_quizzes where course_id = v_course and week_id is not null;
  if n = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_reads=' || n; end if;
  begin update public.hasa_quizzes set position = 1 where id = v_q;
    if (select position from public.hasa_quizzes where id = v_q) is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_moved'; end if;
  exception when insufficient_privilege then pass := pass + 1; end;
  execute 'reset role';

  -- 10. grants
  if not has_function_privilege('authenticated', 'public.hasa_quiz_default_week(uuid,uuid)', 'execute')
     and not has_function_privilege('anon', 'public.hasa_quiz_place()', 'execute')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' grants'; end if;

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
