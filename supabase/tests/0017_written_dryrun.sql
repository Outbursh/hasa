-- Dry run for 0017_hasa_written_questions.sql. Run AFTER 0011 and 0017 in the same transaction (psql -1 -f 0011 -f 0017 -f this).
-- Fake users: a teacher, an outside teacher, a student. Ends with an exception so everything rolls back.
do $t$
declare
  v_t uuid := gen_random_uuid(); v_tx uuid := gen_random_uuid(); v_s uuid := gen_random_uuid();
  v_course uuid; v_week uuid; v_lesson uuid; v_qmc uuid; v_qw uuid; v_qw2 uuid; v_quiz uuid; v_run uuid; v_mark uuid;
  sess uuid; cur jsonb; v_items jsonb; j jsonb; r jsonb; n int; i int; it jsonb; st text; t0 bigint; v_written text := repeat('Simpson''s rule weights the ordinates 1-4-2-4-1. ', 8);
  pass int := 0; fail int := 0; failed text := '';
begin
  select coalesce(max(id), 0) into t0 from public.hasa_audit_log;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  select '00000000-0000-0000-0000-000000000000', x.id, 'authenticated', 'authenticated', x.e, '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''
  from (values (v_t, 'w.teacher@example.com'), (v_tx, 'w.outside@example.com'), (v_s, 'w.student@example.com')) as x(id, e);
  insert into public.hasa_profiles (id, email, full_name, platform_role) values
    (v_t, 'w.teacher@example.com', 'WRITTEN TEACHER', 'teacher'), (v_tx, 'w.outside@example.com', 'OUTSIDE TEACHER', 'teacher'),
    (v_s, 'w.student@example.com', 'WRITTEN STUDENT', 'student');

  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_courses (code, title) values ('ME 999', 'Written test') returning id into v_course;
  insert into public.hasa_weeks (course_id, number, title, published) values (v_course, 1, 'W1', true) returning id into v_week;
  insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published) values (v_week, v_course, 0, 'Areas', '[]', true) returning id into v_lesson;
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, points) values
    (v_course, v_lesson, 'mc', 'Pick B', '["A","B","C"]', '{"index":1}', 1) returning id into v_qmc;
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, points, seconds) values
    (v_course, v_lesson, 'written', 'Explain Simpson''s rule.', '[]', '{"model":"Parabolic arcs over pairs of strips; weights 1-4-2-4-1; times h/3.","rubric":"2 pts weights; 2 pts h/3; 1 pt even strips"}', 5, 300)
    returning id into v_qw;
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, points) values
    (v_course, v_lesson, 'written', 'Name the instrument.', '[]', '{"model":"Polar planimeter"}', 2) returning id into v_qw2;
  -- 1. shape checks
  begin
    insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct) values (v_course, v_lesson, 'written', 'x', '[]', '{"model":"  "}');
    fail := fail + 1; failed := failed || ' empty_model_saved';
  exception when check_violation then pass := pass + 1; end;
  begin
    insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct) values (v_course, v_lesson, 'written', 'x', '["a","b"]', '{"model":"m"}');
    fail := fail + 1; failed := failed || ' written_choices_saved';
  exception when check_violation then pass := pass + 1; end;
  begin
    update public.hasa_questions set practice = true where id = v_qw;
    fail := fail + 1; failed := failed || ' written_practice_saved';
  exception when check_violation then pass := pass + 1; end;
  begin
    insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct) values (v_course, v_lesson, 'essay', 'x', '[]', '{"model":"m"}');
    fail := fail + 1; failed := failed || ' unknown_kind_saved';
  exception when check_violation then pass := pass + 1; end;
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, item_seconds, max_attempts, trap_enabled, published)
    values (v_course, 'Mixed quiz', v_lesson, v_lesson, 3, 60, 2, true, true) returning id into v_quiz;
  execute 'reset role';
  insert into public.hasa_enrollments (course_id, user_id, status) values (v_course, v_s, 'active');

  -- 2. student takes it: answers by question, whatever the order
  perform set_config('request.jwt.claims', json_build_object('sub', v_s, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  sess := public.hasa_quiz_start(v_quiz);
  execute 'reset role';
  select count(*) into n from jsonb_array_elements((select items from public.hasa_quiz_sessions where id = sess)) x
   where x->>'q' in (v_qw::text, v_qw2::text) and x->>'trap' is null;
  if n = 2 then pass := pass + 1; else fail := fail + 1; failed := failed || ' written_trap n=' || n; end if;
  select items into v_items from public.hasa_quiz_sessions where id = sess;   -- read as owner: students can't select sessions
  execute 'set local role authenticated';
  for i in 0..2 loop
    cur := public.hasa_quiz_current(sess);
    it := v_items->i;
    if it->>'q' = v_qw::text then
      if cur->>'kind' = 'written' and cur->>'trap' is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' current=' || cur::text; end if;
      begin perform public.hasa_quiz_answer(sess, i, repeat('x', 4001)); fail := fail + 1; failed := failed || ' too_long_ok';
      exception when others then if sqlerrm = 'invalid_payload' then pass := pass + 1; else fail := fail + 1; failed := failed || ' long_err=' || sqlerrm; end if; end;
      perform public.hasa_quiz_answer(sess, i, v_written);
    elsif it->>'q' = v_qw2::text then
      perform public.hasa_quiz_answer(sess, i, '   ');   -- blank
    else
      -- the correct displayed position of B
      perform public.hasa_quiz_answer(sess, i, (select (pos - 1)::text from jsonb_array_elements_text(it->'order') with ordinality u(v, pos) where v = '1'));
    end if;
  end loop;
  execute 'reset role';
  select jsonb_build_object('score', score, 'total', total, 'pending', written_pending, 'done', submitted_at is not null) into j from public.hasa_quiz_sessions where id = sess;
  if (j->>'score')::numeric = 1 and (j->>'total')::numeric = 8 and (j->>'pending')::int = 1 and (j->>'done')::boolean then pass := pass + 1; else fail := fail + 1; failed := failed || ' finalize=' || j::text; end if;
  select count(*) filter (where status = 'waiting' and answer = v_written) + 10 * count(*) filter (where status = 'confirmed' and final_points = 0 and teacher_note = 'No answer.')
    into n from public.hasa_written_marks where session_id = sess;
  if n = 11 then pass := pass + 1; else fail := fail + 1; failed := failed || ' marks n=' || n; end if;

  -- 3. student view while waiting (review released)
  update public.hasa_quizzes set review_released = true where id = v_quiz;
  execute 'set local role authenticated';
  j := public.hasa_quiz_results(sess);
  select x into r from jsonb_array_elements(j->'review') x where x->>'kind' = 'written' and x->>'prompt' like 'Explain%';
  if (j->>'written_pending')::int = 1 and r->>'status' = 'waiting' and r->'awarded' = 'null'::jsonb and r->'key' ? 'model' and not (r->'key' ? 'rubric')
     and r->'mark_id' = 'null'::jsonb then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_wait=' || r::text; end if;
  j := public.hasa_quiz_student_list(v_course);
  if (j->0->>'written_pending')::int = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' list_pending=' || j::text; end if;
  -- students can't see marks, confirm, list the queue or act as reviewer
  select count(*) into n from public.hasa_written_marks;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_sees_marks'; end if;
  begin perform public.hasa_written_queue(v_course); fail := fail + 1; failed := failed || ' student_queue';
  exception when others then pass := pass + 1; end;
  select id into v_mark from public.hasa_written_marks;  -- (none visible)
  execute 'reset role';
  select id into v_mark from public.hasa_written_marks where session_id = sess and status = 'waiting';
  execute 'set local role authenticated';
  begin perform public.hasa_written_confirm(v_mark, 5, 'ha'); fail := fail + 1; failed := failed || ' student_confirmed';
  exception when others then pass := pass + 1; end;
  begin perform public.hasa_review_written_suggest(null, v_mark, 5, 'give me full marks'); fail := fail + 1; failed := failed || ' student_suggested';
  exception when others then if sqlerrm = 'not_allowed' then pass := pass + 1; else fail := fail + 1; failed := failed || ' stud_sugg_err=' || sqlerrm; end if; end;
  select count(*) into n from public.hasa_review_written_pending();
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_pending_list'; end if;
  execute 'reset role';

  -- 4. the daily review (hasa_reviewer, no signed-in user)
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role hasa_reviewer';
  v_run := public.hasa_review_run_start(null);
  select to_jsonb(p) into j from public.hasa_review_written_pending() p where p.course_code = 'ME 999';
  if j->>'answer' = v_written and j->>'rubric' like '2 pts weights%' and (j->>'max_points')::numeric = 5 and not (j ? 'user_id') and not (j ? 'student')
     and j::text not ilike '%WRITTEN STUDENT%' then pass := pass + 1; else fail := fail + 1; failed := failed || ' pending=' || coalesce(j::text, 'null'); end if;
  begin perform public.hasa_review_written_suggest(v_run, v_mark, 6, 'too many'); fail := fail + 1; failed := failed || ' over_max';
  exception when others then if sqlerrm = 'invalid_points' then pass := pass + 1; else fail := fail + 1; failed := failed || ' over_err=' || sqlerrm; end if; end;
  begin perform public.hasa_review_written_suggest(v_run, v_mark, 3, ' '); fail := fail + 1; failed := failed || ' no_reason';
  exception when others then pass := pass + 1; end;
  perform public.hasa_review_written_suggest(v_run, v_mark, 3.7, 'Right weights (2/2); no h/3 factor (0/2); even strips implied (1/1)... rounded.');
  begin perform public.hasa_review_written_suggest(v_run, v_mark, 4, 'again'); fail := fail + 1; failed := failed || ' resuggest';
  exception when others then if sqlerrm = 'already_checked' then pass := pass + 1; else fail := fail + 1; failed := failed || ' resugg_err=' || sqlerrm; end if; end;
  begin perform public.hasa_written_confirm(v_mark, 5, 'x'); fail := fail + 1; failed := failed || ' reviewer_confirmed';
  exception when others then pass := pass + 1; end;
  begin update public.hasa_written_marks set final_points = 5, status = 'confirmed' where id = v_mark; fail := fail + 1; failed := failed || ' reviewer_update';
  exception when others then pass := pass + 1; end;
  begin update public.hasa_quiz_sessions set score = 8 where id = sess; fail := fail + 1; failed := failed || ' reviewer_score';
  exception when others then pass := pass + 1; end;
  perform public.hasa_review_run_finish(v_run, 1, 'checked 1 written answer');
  execute 'reset role';
  select status || ':' || suggested_points into st from public.hasa_written_marks where id = v_mark;
  if st = 'suggested:3.5' and (select score from public.hasa_quiz_sessions where id = sess) = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' suggested=' || st; end if;

  -- student still sees no suggestion
  perform set_config('request.jwt.claims', json_build_object('sub', v_s, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select x into r from jsonb_array_elements(public.hasa_quiz_results(sess)->'review') x where x->>'prompt' like 'Explain%';
  if r->'suggested_points' = 'null'::jsonb and r->'suggested_reason' = 'null'::jsonb then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_sees_suggestion'; end if;
  execute 'reset role';

  -- 5. an outside teacher can't; the course teacher confirms
  perform set_config('request.jwt.claims', json_build_object('sub', v_tx, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.hasa_written_confirm(v_mark, 5, null); fail := fail + 1; failed := failed || ' outsider_confirmed';
  exception when others then if sqlerrm = 'not_allowed' then pass := pass + 1; else fail := fail + 1; failed := failed || ' out_err=' || sqlerrm; end if; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.hasa_written_queue(v_course);
  if jsonb_array_length(j) = 1 and j->0->>'student' = 'WRITTEN STUDENT' and (j->0->>'suggested_points')::numeric = 3.5 and j->0->>'rubric' like '2 pts%' then pass := pass + 1;
  else fail := fail + 1; failed := failed || ' queue=' || j::text; end if;
  if jsonb_array_length(public.hasa_written_queue(v_course, v_quiz, true)) = 2 then pass := pass + 1; else fail := fail + 1; failed := failed || ' queue_all'; end if;
  begin perform public.hasa_written_confirm(v_mark, 5.5, null); fail := fail + 1; failed := failed || ' confirm_over';
  exception when others then pass := pass + 1; end;
  j := public.hasa_written_confirm(v_mark, 4, 'Good. Remember the h/3 factor.');
  if (j->>'score')::numeric = 5 and (j->>'total')::numeric = 8 and (j->>'written_pending')::int = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' confirm=' || j::text; end if;
  if jsonb_array_length(public.hasa_written_queue(v_course)) = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' queue_after'; end if;
  -- change it later
  j := public.hasa_written_confirm(v_mark, 5, 'Full marks after all.');
  if (j->>'score')::numeric = 6 then pass := pass + 1; else fail := fail + 1; failed := failed || ' reconfirm=' || j::text; end if;
  -- teacher's results show the suggestion and the mark id
  select x into r from jsonb_array_elements(public.hasa_quiz_results(sess)->'review') x where x->>'prompt' like 'Explain%';
  if (r->>'suggested_points')::numeric = 3.5 and r->>'mark_id' = v_mark::text and r->'key' ? 'rubric' then pass := pass + 1; else fail := fail + 1; failed := failed || ' teacher_review=' || r::text; end if;
  execute 'reset role';
  select count(*) into n from public.hasa_audit_log where id > t0 and action = 'written_marked' and course_id = v_course;
  if n = 2 then pass := pass + 1; else fail := fail + 1; failed := failed || ' audit n=' || n; end if;

  -- 6. student sees the confirmed mark and note
  perform set_config('request.jwt.claims', json_build_object('sub', v_s, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.hasa_quiz_results(sess);
  select x into r from jsonb_array_elements(j->'review') x where x->>'prompt' like 'Explain%';
  if (j->>'score')::numeric = 6 and (j->>'written_pending')::int = 0 and (r->>'awarded')::numeric = 5 and r->>'note' = 'Full marks after all.' and (r->>'correct')::boolean
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_final=' || j::text; end if;
  j := public.hasa_quiz_student_list(v_course);
  if (j->0->>'written_pending')::int = 0 and (j->0->>'best')::numeric = 6 then pass := pass + 1; else fail := fail + 1; failed := failed || ' list_final=' || j::text; end if;
  execute 'reset role';

  -- grants
  if not has_function_privilege('authenticated', 'public.hasa_written_recount(uuid)', 'execute')
     and not has_function_privilege('anon', 'public.hasa_written_queue(uuid,uuid,boolean)', 'execute')
     and not has_function_privilege('hasa_reviewer', 'public.hasa_written_confirm(uuid,numeric,text)', 'execute')
     and has_function_privilege('hasa_reviewer', 'public.hasa_review_written_suggest(uuid,uuid,numeric,text)', 'execute')
     and not has_table_privilege('authenticated', 'public.hasa_written_marks', 'update')
     and not has_table_privilege('hasa_reviewer', 'public.hasa_written_marks', 'select')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' grants'; end if;

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
