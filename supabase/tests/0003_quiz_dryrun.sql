-- Dry run for 0003_hasa_grading_quizzes.sql (schema version: 0003). Run AFTER the migration text in the same transaction.
-- Uses the ME 322L course and its Week 1 lessons; makes a fake student; ends with an exception so everything rolls back.
-- Last run 2026-12-12: TESTS: 23 passed, 0 failed.
do $t$
declare
  v_admin uuid := (select id from public.hasa_profiles where platform_role = 'admin' order by created_at limit 1);
  v_course uuid := (select id from public.hasa_courses where code = 'ME 322L' order by created_at limit 1);
  v_l1 uuid; v_l2 uuid; v_l3 uuid; v_l6 uuid;
  v_stu uuid := gen_random_uuid(); v_out uuid := gen_random_uuid();
  v_quiz uuid; v_quiz2 uuid; v_s uuid; v_s2 uuid; cur jsonb; r jsonb; ans text; trap int; k int; n int;
  pass int := 0; fail int := 0; failed text := '';
begin
  select id into v_l1 from public.hasa_lessons where course_id = v_course order by position limit 1 offset 1;  -- Irregular areas
  select id into v_l2 from public.hasa_lessons where course_id = v_course order by position limit 1 offset 2;  -- Method 1
  select id into v_l3 from public.hasa_lessons where course_id = v_course order by position limit 1 offset 3;  -- Method 2
  select id into v_l6 from public.hasa_lessons where course_id = v_course order by position limit 1 offset 5;  -- Lab activity
  if v_course is null or v_l3 is null then raise exception 'fixture missing'; end if;

  -- grading constraint
  if (select public.hasa_grading_ok(grading) from public.hasa_courses where id = v_course) then pass := pass + 1; else fail := fail + 1; failed := failed || ' default_grading_invalid'; end if;
  if not public.hasa_grading_ok('{"final_mode":"average","terms":[{"name":"P","components":[{"name":"A","weight":60},{"name":"B","weight":30}]}]}') then pass := pass + 1; else fail := fail + 1; failed := failed || ' grading_sum_not_checked'; end if;
  if not public.hasa_grading_ok('{"final_mode":"weighted","terms":[{"name":"P","weight":50,"components":[{"name":"A","weight":100}]}]}') then pass := pass + 1; else fail := fail + 1; failed := failed || ' term_weights_not_checked'; end if;

  -- people
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_stu, 'authenticated', 'authenticated', 'dryrun.quizstudent@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''),
         ('00000000-0000-0000-0000-000000000000', v_out, 'authenticated', 'authenticated', 'dryrun.outsider@example.com', '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', '');
  insert into public.hasa_profiles (id, email, platform_role) values (v_stu, 'dryrun.quizstudent@example.com', 'student'), (v_out, 'dryrun.outsider@example.com', 'student');
  insert into public.hasa_enrollments (course_id, user_id) values (v_course, v_stu);

  -- teacher (admin) builds a bank and two quizzes
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct) values
    (v_course, v_l2, 'mc', 'Q grid', '["a","b","c","d"]', '{"index":2}'),
    (v_course, v_l3, 'numeric', 'Q trap rule', '[]', '{"value":32.10,"tol":1,"tol_type":"pct","unit":"cm²"}'),
    (v_course, v_l3, 'mc', 'Q simpson', '["odd","even"]', '{"index":1}'),
    (v_course, v_l6, 'mc', 'Q outside range', '["x","y"]', '{"index":0}');
  begin
    insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct) values (v_course, v_l2, 'mc', 'bad', '["a"]', '{"index":3}');
    fail := fail + 1; failed := failed || ' bad_question_saved';
  exception when others then pass := pass + 1; end;
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, item_seconds, max_attempts, max_leaves, trap_enabled, published)
  values (v_course, 'Quiz 1', v_l3, v_l1, 10, 60, 1, 2, true, true) returning id into v_quiz;   -- picked backwards on purpose
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, max_leaves, published)
  values (v_course, 'Quiz 2', v_l2, v_l2, 5, 1, true) returning id into v_quiz2;
  select count(*) into n from public.hasa_quiz_lessons(v_quiz);
  if n = 3 then pass := pass + 1; else fail := fail + 1; failed := failed || ' range_count=' || n; end if;
  execute 'reset role';

  -- outsider can't see or start
  perform set_config('request.jwt.claims', json_build_object('sub', v_out, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_quizzes where course_id = v_course;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' outsider_sees_quiz'; end if;
  begin perform public.hasa_quiz_start(v_quiz); fail := fail + 1; failed := failed || ' outsider_started';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- student: no access to bank or sessions, but can take the quiz
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_questions where course_id = v_course;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_reads_bank'; end if;
  v_s := public.hasa_quiz_start(v_quiz);
  if public.hasa_quiz_start(v_quiz) = v_s then pass := pass + 1; else fail := fail + 1; failed := failed || ' resume_made_new_session'; end if;
  select count(*) into n from public.hasa_quiz_sessions;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_reads_sessions'; end if;
  cur := public.hasa_quiz_current(v_s);
  if (cur->>'count')::int = 3 then pass := pass + 1; else fail := fail + 1; failed := failed || ' item_count=' || coalesce(cur->>'count', 'null'); end if;
  if cur::text not like '%"index": 2}%' and cur ? 'prompt' and not (cur ? 'correct') then pass := pass + 1; else fail := fail + 1; failed := failed || ' current_leaks_answer'; end if;
  if (cur->>'trap') is not null then pass := pass + 1; else fail := fail + 1; failed := failed || ' no_trap_text'; end if;
  -- answer every item correctly: look up the key as the test superuser (not possible for the student)
  k := 0;
  while not coalesce((cur->>'done')::boolean, false) loop
    execute 'reset role';
    select case when q.kind = 'numeric' then '32.2'   -- within 1%
                else (select (pos - 1)::text from jsonb_array_elements_text(s.items->k->'order') with ordinality u(v, pos) where v::int = (q.correct->>'index')::int) end
      into ans
      from public.hasa_quiz_sessions s join public.hasa_questions q on q.id = (s.items->k->>'q')::uuid where s.id = v_s;
    execute 'set local role authenticated';
    if (cur->>'index')::int <> k then exit; end if;
    cur := public.hasa_quiz_answer(v_s, k, ans);
    k := k + 1;
  end loop;
  r := public.hasa_quiz_results(v_s);
  if (r->>'score')::numeric = 3 and (r->>'total')::numeric = 3 and r->>'finalized_by' = 'completed' then pass := pass + 1; else fail := fail + 1; failed := failed || ' score=' || coalesce(r->>'score', 'null'); end if;
  if r->'review' = 'null'::jsonb or r->'review' is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' review_before_release'; end if;
  begin perform public.hasa_quiz_start(v_quiz); fail := fail + 1; failed := failed || ' second_attempt_allowed';
  exception when others then pass := pass + 1; end;
  -- quiz 2: trap answer + leaves end the attempt
  v_s2 := public.hasa_quiz_start(v_quiz2);
  perform public.hasa_quiz_report(v_s2, '[{"type":"open"}]');
  r := public.hasa_quiz_report(v_s2, '[{"type":"leave","ms":4000}]');
  if not coalesce((r->>'done')::boolean, false) then pass := pass + 1; else fail := fail + 1; failed := failed || ' ended_too_early'; end if;
  r := public.hasa_quiz_report(v_s2, '[{"type":"open"}]');   -- reopen counts as the 2nd leave > max 1
  if r->>'ended' = 'leave_limit' then pass := pass + 1; else fail := fail + 1; failed := failed || ' leave_limit_not_enforced'; end if;
  execute 'reset role';

  -- trap detection on a fresh session (as superuser: build a session answering with the trap)
  update public.hasa_quizzes set max_attempts = 3 where id = v_quiz2;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_s2 := public.hasa_quiz_start(v_quiz2);
  execute 'reset role';
  select (items->0->>'trap')::int into trap from public.hasa_quiz_sessions where id = v_s2;
  execute 'set local role authenticated';
  perform public.hasa_quiz_answer(v_s2, 0, trap::text);
  execute 'reset role';
  if (select trap_hits = 1 and score = 0 from public.hasa_quiz_sessions where id = v_s2) then pass := pass + 1; else fail := fail + 1; failed := failed || ' trap_not_counted'; end if;

  -- teacher: grant, results with review, finalize_expired
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_quiz_grants (quiz_id, user_id, extra_attempts) values (v_quiz, v_stu, 1);
  r := public.hasa_quiz_results(v_s);
  if jsonb_array_length(r->'review') = 3 and (r->>'trap_hits') is not null then pass := pass + 1; else fail := fail + 1; failed := failed || ' teacher_review_missing'; end if;
  select count(*) into n from public.hasa_quiz_sessions where quiz_id in (v_quiz, v_quiz2);
  if n = 3 then pass := pass + 1; else fail := fail + 1; failed := failed || ' teacher_sessions=' || n; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.hasa_quiz_start(v_quiz); pass := pass + 1;
  exception when others then fail := fail + 1; failed := failed || ' grant_not_honoured(' || sqlerrm || ')'; end;
  r := public.hasa_quiz_student_list(v_course);
  if jsonb_array_length(r) = 2 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_list=' || jsonb_array_length(r); end if;
  execute 'reset role';

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
