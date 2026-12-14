-- Dry run for 0012_hasa_lesson_practice.sql. Run AFTER the migration text in the same transaction.
-- Fake users: a teacher with their own course, an enrolled student, an outsider. Ends with an exception → rollback.
-- Not yet run against the live schema (needs Earl's go).
do $t$
declare
  v_t uuid := gen_random_uuid(); v_stu uuid := gen_random_uuid(); v_out uuid := gen_random_uuid();
  v_course uuid; v_w1 uuid; v_w2 uuid; v_l1 uuid; v_l2 uuid; v_l3 uuid; v_qp uuid; v_qn uuid; v_qg uuid; v_qh uuid;
  v_quiz uuid; v_quiz2 uuid; r jsonb; n int;
  pass int := 0; fail int := 0; failed text := '';
begin
  -- fixtures
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  select '00000000-0000-0000-0000-000000000000', x.id, 'authenticated', 'authenticated', x.e, '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''
  from (values (v_t, 'dryrun.pteacher@example.com'), (v_stu, 'dryrun.pstudent@example.com'), (v_out, 'dryrun.poutsider@example.com')) as x(id, e);
  insert into public.hasa_profiles (id, email, full_name, platform_role) values
    (v_t, 'dryrun.pteacher@example.com', 'P Teacher', 'teacher'), (v_stu, 'dryrun.pstudent@example.com', 'P Student', 'student'),
    (v_out, 'dryrun.poutsider@example.com', 'P Outsider', 'student');
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_courses (code, title) values ('PRAC 1', 'Practice dry run') returning id into v_course;
  insert into public.hasa_weeks (course_id, number, title, published) values (v_course, 1, 'Open week', true) returning id into v_w1;
  insert into public.hasa_weeks (course_id, number, title, published) values (v_course, 2, 'Hidden week', false) returning id into v_w2;
  insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published) values
    (v_w1, v_course, 0, 'L1 published', '[]', true) returning id into v_l1;
  insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published) values
    (v_w1, v_course, 1, 'L2 draft', '[]', false) returning id into v_l2;
  insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published) values
    (v_w2, v_course, 0, 'L3 in hidden week', '[]', true) returning id into v_l3;
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, explanation, practice, active) values
    (v_course, v_l1, 'mc', 'Simpson needs?', '["even strips","odd strips"]', '{"index":0}', 'Pairs of strips.', true, false) returning id into v_qp;
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, correct, explanation, practice, active) values
    (v_course, v_l1, 'numeric', 'Area?', '{"value":21.3333,"tol":0.05,"tol_type":"abs","unit":"cm²"}', '(2/3)(32)', true, false) returning id into v_qn;
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, practice, active) values
    (v_course, v_l1, 'mc', 'Graded only', '["a","b"]', '{"index":1}', false, true) returning id into v_qg;
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, practice, active) values
    (v_course, v_l3, 'mc', 'Hidden week practice', '["a","b"]', '{"index":1}', true, false) returning id into v_qh;
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, max_attempts, published)
    values (v_course, 'Quiz L1-L2', v_l1, v_l2, 5, 1, true) returning id into v_quiz;
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, max_attempts, published)
    values (v_course, 'Unpublished quiz', v_l1, v_l1, 5, 1, false) returning id into v_quiz2;
  execute 'reset role';
  insert into public.hasa_enrollments (course_id, user_id, status) values (v_course, v_stu, 'active');

  -- 1. student: practice list for a published lesson, no keys, graded-only question left out
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.hasa_lesson_practice(v_l1);
  if jsonb_array_length(r) = 2 then pass := pass + 1; else fail := fail + 1; failed := failed || ' list_count=' || jsonb_array_length(r); end if;
  if r::text not like '%correct%' and r::text not like '%explanation%' and r::text not like '%21.3333%' and r::text like '%cm²%'
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' list_leaks_key'; end if;
  -- 2. checking
  r := public.hasa_practice_check(v_qp, '0');
  if (r->>'correct')::boolean and (r->>'key')::int = 0 and r->>'explanation' = 'Pairs of strips.' then pass := pass + 1; else fail := fail + 1; failed := failed || ' mc_right ' || r::text; end if;
  r := public.hasa_practice_check(v_qp, '1');
  if not (r->>'correct')::boolean then pass := pass + 1; else fail := fail + 1; failed := failed || ' mc_wrong'; end if;
  r := public.hasa_practice_check(v_qn, '21.3');
  if (r->>'correct')::boolean and (r->'key'->>'value')::numeric = 21.3333 then pass := pass + 1; else fail := fail + 1; failed := failed || ' num_right ' || r::text; end if;
  r := public.hasa_practice_check(v_qn, '20');
  if not (r->>'correct')::boolean then pass := pass + 1; else fail := fail + 1; failed := failed || ' num_wrong'; end if;
  -- 3. not available: graded-only question, lesson in a hidden week, draft lesson
  begin perform public.hasa_practice_check(v_qg, '1'); fail := fail + 1; failed := failed || ' graded_q_checkable';
  exception when insufficient_privilege then pass := pass + 1; end;
  begin perform public.hasa_practice_check(v_qh, '1'); fail := fail + 1; failed := failed || ' hidden_week_checkable';
  exception when insufficient_privilege then pass := pass + 1; end;
  if jsonb_array_length(public.hasa_lesson_practice(v_l3)) = 0 and jsonb_array_length(public.hasa_lesson_practice(v_l2)) = 0
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' hidden_lessons_listed'; end if;
  -- 4. quizzes covering the lesson: only the published one
  r := public.hasa_lesson_quizzes(v_l1);
  if r = jsonb_build_array(v_quiz) then pass := pass + 1; else fail := fail + 1; failed := failed || ' lesson_quizzes ' || r::text; end if;
  -- 5. students still can't read the question table directly
  select count(*) into n from public.hasa_questions where course_id = v_course;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_reads_questions=' || n; end if;
  execute 'reset role';

  -- 6. outsider sees nothing
  perform set_config('request.jwt.claims', json_build_object('sub', v_out, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if jsonb_array_length(public.hasa_lesson_practice(v_l1)) = 0 and jsonb_array_length(public.hasa_lesson_quizzes(v_l1)) = 0
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' outsider_sees'; end if;
  begin perform public.hasa_practice_check(v_qp, '0'); fail := fail + 1; failed := failed || ' outsider_checks';
  exception when insufficient_privilege then pass := pass + 1; end;
  execute 'reset role';

  -- 7. teacher sees practice in the hidden week; a hold removes a question from practice
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if jsonb_array_length(public.hasa_lesson_practice(v_l3)) = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' teacher_hidden_week'; end if;
  execute 'reset role';
  insert into public.hasa_reviews (course_id, question_id, category, severity, summary, hold, status)
    values (v_course, v_qp, 'answer_key', 'serious', 'dry run hold', true, 'open');
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if jsonb_array_length(public.hasa_lesson_practice(v_l1)) = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' held_listed'; end if;
  begin perform public.hasa_practice_check(v_qp, '0'); fail := fail + 1; failed := failed || ' held_checkable';
  exception when insufficient_privilege then pass := pass + 1; end;
  execute 'reset role';

  -- 8. grants
  if not has_function_privilege('anon', 'public.hasa_practice_check(uuid,text)', 'execute')
     and not has_function_privilege('anon', 'public.hasa_lesson_practice(uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.hasa_can_read_lesson(uuid)', 'execute')
     and has_function_privilege('authenticated', 'public.hasa_lesson_quizzes(uuid)', 'execute')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' grants'; end if;

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
