-- Dry run for 0011_hasa_stage_c.sql (schema version: 0011). Run AFTER the migration text in the same transaction.
-- Run 2026-12-13 #1: 27/9 (variant 'v' appended as a separate item: bracket bug in hasa_quiz_start, fixed). Fake users: owner teacher, second teacher, outsider teacher, students in sections A/B, a student who never checks in.
do $t$
declare
  v_admin uuid := (select id from public.hasa_profiles where platform_role = 'admin' order by created_at limit 1);
  v_t uuid := gen_random_uuid(); v_t2 uuid := gen_random_uuid(); v_tx uuid := gen_random_uuid();
  v_s1 uuid := gen_random_uuid(); v_s2 uuid := gen_random_uuid(); v_s3 uuid := gen_random_uuid(); v_s4 uuid := gen_random_uuid();
  v_course uuid; v_secA uuid; v_secB uuid; v_week uuid; v_lesson uuid; v_qmc uuid; v_qnum uuid; v_quiz uuid; v_quiz2 uuid;
  att public.hasa_attendance_sessions; att2 public.hasa_attendance_sessions; j jsonb; r jsonb; n int; st text; sess uuid; it jsonb; cur jsonb; v_code text; t0 bigint; v_rev uuid; v_ans text; diag text;
  pass int := 0; fail int := 0; failed text := '';
begin
  select coalesce(max(id), 0) into t0 from public.hasa_audit_log;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  select '00000000-0000-0000-0000-000000000000', x.id, 'authenticated', 'authenticated', x.e, '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''
  from (values (v_t, 'dryrun.owner@example.com'), (v_t2, 'dryrun.co@example.com'), (v_tx, 'dryrun.outsidet@example.com'),
               (v_s1, 'dryrun.s1@example.com'), (v_s2, 'dryrun.s2@example.com'), (v_s3, 'dryrun.s3@example.com'), (v_s4, 'dryrun.s4@example.com')) as x(id, e);
  insert into public.hasa_profiles (id, email, full_name, platform_role) values
    (v_t, 'dryrun.owner@example.com', 'Owner Teacher', 'teacher'), (v_t2, 'dryrun.co@example.com', 'Co Teacher', 'teacher'),
    (v_tx, 'dryrun.outsidet@example.com', 'Outside Teacher', 'teacher'), (v_s1, 'dryrun.s1@example.com', 'Student One', 'student'),
    (v_s2, 'dryrun.s2@example.com', 'Student Two', 'student'), (v_s3, 'dryrun.s3@example.com', 'Student Three', 'student'),
    (v_s4, 'dryrun.s4@example.com', 'Student Four', 'student');

  -- owner builds a course
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_courses (code, title, level) values ('SCI 9', 'Science 9', 'jhs') returning id into v_course;
  insert into public.hasa_sections (course_id, name) values (v_course, 'A') returning id into v_secA;
  insert into public.hasa_sections (course_id, name) values (v_course, 'B') returning id into v_secB;
  insert into public.hasa_weeks (course_id, number, title, published) values (v_course, 1, 'W1', true) returning id into v_week;
  insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published) values (v_week, v_course, 0, 'Adding', '[]', true) returning id into v_lesson;
  execute 'reset role';
  insert into public.hasa_enrollments (course_id, user_id, section_id, status) values
    (v_course, v_s1, v_secA, 'active'), (v_course, v_s2, v_secB, 'active'), (v_course, v_s3, v_secA, 'active');

  -- 2. co-teachers
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.hasa_add_co_teacher(v_course, 'DRYRUN.CO@example.com ');
  perform public.hasa_add_co_teacher(v_course, 'dryrun.co@example.com');   -- twice: no duplicate
  begin perform public.hasa_add_co_teacher(v_course, 'dryrun.s1@example.com'); fail := fail + 1; failed := failed || ' student_added_as_teacher';
  exception when others then if sqlerrm = 'not_a_teacher' then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_add_err=' || sqlerrm; end if; end;
  begin perform public.hasa_add_co_teacher(v_course, 'nobody@example.com'); fail := fail + 1; failed := failed || ' unknown_added';
  exception when others then pass := pass + 1; end;
  r := public.hasa_course_staff_list(v_course);
  execute 'reset role';
  if j->>'name' ilike 'Co Teacher' and jsonb_array_length(r) = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' staff_list=' || r::text; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_t2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  if public.hasa_is_teacher_of(v_course) then pass := pass + 1; else fail := fail + 1; failed := failed || ' co_not_teacher'; end if;
  begin perform public.hasa_add_co_teacher(v_course, 'dryrun.outsidet@example.com'); fail := fail + 1; failed := failed || ' co_added_co';
  exception when others then pass := pass + 1; end;
  execute 'reset role';

  -- 3. attendance
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  att := public.hasa_attendance_open(v_course, 'Week 1 class', 60, null, v_secA);
  execute 'reset role';
  if att.code ~ '^[A-Z0-9]{6}$' and att.section_id = v_secA then pass := pass + 1; else fail := fail + 1; failed := failed || ' open_bad'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_s1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.hasa_attendance_check_in(lower(att.code));
  j := public.hasa_attendance_check_in(att.code);   -- again: stays present
  execute 'reset role';
  if j->>'status' = 'present' and (select count(*) from public.hasa_attendance where session_id = att.id and user_id = v_s1) = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' checkin=' || j::text; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_s2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.hasa_attendance_check_in(att.code); fail := fail + 1; failed := failed || ' wrong_section_in';
  exception when others then if sqlerrm = 'wrong_section' then pass := pass + 1; else fail := fail + 1; failed := failed || ' ws_err=' || sqlerrm; end if; end;
  begin perform public.hasa_attendance_check_in('ZZZZZZ'); fail := fail + 1; failed := failed || ' bad_code_in';
  exception when others then pass := pass + 1; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_s4, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.hasa_attendance_check_in(att.code); fail := fail + 1; failed := failed || ' outsider_in';
  exception when others then if sqlerrm = 'not_enrolled' then pass := pass + 1; else fail := fail + 1; failed := failed || ' out_err=' || sqlerrm; end if; end;
  execute 'reset role';
  -- late and closed (move the meeting's clock back as the database owner)
  update public.hasa_attendance_sessions set opens_at = now() - interval '20 minutes', late_after_minutes = 10 where id = att.id;
  perform set_config('request.jwt.claims', json_build_object('sub', v_s3, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  j := public.hasa_attendance_check_in(att.code);
  execute 'reset role';
  if j->>'status' = 'late' then pass := pass + 1; else fail := fail + 1; failed := failed || ' late=' || j::text; end if;
  update public.hasa_attendance set status = 'absent' where session_id = att.id and user_id = v_s3;   -- reset s3 for the gating test
  update public.hasa_attendance_sessions set closes_at = now() - interval '1 minute' where id = att.id;
  perform set_config('request.jwt.claims', json_build_object('sub', v_s3, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.hasa_attendance_check_in(att.code); fail := fail + 1; failed := failed || ' closed_in';
  exception when others then if sqlerrm = 'closed' then pass := pass + 1; else fail := fail + 1; failed := failed || ' closed_err=' || sqlerrm; end if; end;
  execute 'reset role';
  -- teacher marks: logged; self check-ins not logged
  perform set_config('request.jwt.claims', json_build_object('sub', v_t2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.hasa_attendance_mark(att.id, v_s2, 'excused');
  begin perform public.hasa_attendance_mark(att.id, v_s4, 'present'); fail := fail + 1; failed := failed || ' marked_non_member';
  exception when others then pass := pass + 1; end;
  execute 'reset role';
  if exists (select 1 from public.hasa_audit_log where id > t0 and action = 'attendance_marked' and entity_id = v_s2 and actor = v_t2)
     and not exists (select 1 from public.hasa_audit_log where id > t0 and action = 'attendance_marked' and entity_id = v_s1)
     and exists (select 1 from public.hasa_audit_log where id > t0 and action = 'attendance_opened' and entity_id = att.id)
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' attendance_log'; end if;
  -- students see only their own records; outsiders nothing
  perform set_config('request.jwt.claims', json_build_object('sub', v_s1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_attendance;
  execute 'reset role';
  if n = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_sees_att=' || n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_tx, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_attendance_sessions where course_id = v_course;
  execute 'reset role';
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' outsider_sees_sessions'; end if;

  -- 5. questions with generated numbers; quiz gated by attendance + check-out
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, variants, generator) values
    (v_course, v_lesson, 'numeric', 'What is {a} + {b}?', '[]', '{"value": 0, "tol": 0, "tol_type": "abs"}',
     '[{"prompt":"What is 2 + 3?","value":5},{"prompt":"What is 4 + 4?","value":8},{"prompt":"What is 10 + 7?","value":17}]',
     '{"template":"What is {a} + {b}?","formula":"a+b"}') returning id into v_qnum;
  begin
    insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, variants) values
      (v_course, v_lesson, 'mc', 'x', '["a","b"]', '{"index":0}', '[{"prompt":"y","value":1}]');
    fail := fail + 1; failed := failed || ' mc_variants_saved';
  exception when check_violation then pass := pass + 1; end;
  begin
    insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, variants) values
      (v_course, v_lesson, 'numeric', 'x', '[]', '{"value":1,"tol":0}', '[{"prompt":"y","value":"one"}]');
    fail := fail + 1; failed := failed || ' text_value_saved';
  exception when check_violation then pass := pass + 1; end;
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, max_attempts, trap_enabled, published, attendance_session_id, require_checkout)
    values (v_course, 'Gated quiz', v_lesson, v_lesson, 5, 3, true, true, att.id, true) returning id into v_quiz;
  execute 'reset role';

  -- s3 is absent → not_present; s2 excused → allowed; s1 present → takes it
  perform set_config('request.jwt.claims', json_build_object('sub', v_s3, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.hasa_quiz_start(v_quiz); fail := fail + 1; failed := failed || ' absent_started';
  exception when others then if sqlerrm = 'not_present' then pass := pass + 1; else fail := fail + 1; failed := failed || ' absent_err=' || sqlerrm; end if; end;
  j := public.hasa_quiz_student_list(v_course);
  execute 'reset role';
  if (j->0->>'requires_attendance')::boolean and not (j->0->>'present')::boolean and (j->0->>'requires_checkout')::boolean then pass := pass + 1; else fail := fail + 1; failed := failed || ' list_flags=' || j::text; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_s2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin sess := public.hasa_quiz_start(v_quiz); pass := pass + 1;
  exception when others then fail := fail + 1; failed := failed || ' excused_blocked=' || sqlerrm; end;
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub', v_s1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  sess := public.hasa_quiz_start(v_quiz);
  cur := public.hasa_quiz_current(sess);
  execute 'reset role';
  select items->0 into it from public.hasa_quiz_sessions where id = sess;
  if (select jsonb_array_length(items) from public.hasa_quiz_sessions where id = sess) = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' item_count'; end if;
  if it ? 'v' and cur->>'prompt' = (select variants->((it->>'v')::int)->>'prompt' from public.hasa_questions where id = v_qnum) and cur->>'prompt' not like '%{a}%'
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' variant_prompt=' || coalesce(cur->>'prompt', 'null'); end if;
  if (it->>'trap')::numeric <> (select (variants->((it->>'v')::int)->>'value')::numeric from public.hasa_questions where id = v_qnum)
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' trap_equals_answer'; end if;
  select variants->((it->>'v')::int)->>'value' into v_ans from public.hasa_questions where id = v_qnum;   -- read as owner: students can't see keys
  perform set_config('request.jwt.claims', json_build_object('sub', v_s1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.hasa_quiz_answer(sess, 0, v_ans);
  r := public.hasa_quiz_results(sess);
  j := public.hasa_quiz_student_list(v_course);
  execute 'reset role';
  if (select score = 1 and total = 1 and checkout_code ~ '^[A-Z0-9]{6}$' from public.hasa_quiz_sessions where id = sess) then pass := pass + 1; else fail := fail + 1; failed := failed || ' variant_graded'; end if;
  select checkout_code into v_code from public.hasa_quiz_sessions where id = sess;
  select format('ans=%s score=%s/%s sub=%s by=%s code=%s req=%s items=%s answers=%s', v_ans, s.score, s.total, s.submitted_at is not null, s.finalized_by,
                s.checkout_code, q.require_checkout, jsonb_array_length(s.items), s.answers)
    into diag from public.hasa_quiz_sessions s join public.hasa_quizzes q on q.id = s.quiz_id where s.id = sess;
  if (r->>'checkout_required')::boolean and r->>'checkout_code' = v_code and r->'score' is null then pass := pass + 1; else fail := fail + 1; failed := failed || ' results_before_checkout=' || r::text; end if;
  if j->0->>'pending_checkout' = v_code and j->0->'best' = 'null'::jsonb then pass := pass + 1; else fail := fail + 1; failed := failed || ' list_pending=' || (j->0)::text; end if;

  -- checkout: outsider teacher can't, course teacher can (once)
  perform set_config('request.jwt.claims', json_build_object('sub', v_tx, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.hasa_quiz_checkout(v_code); fail := fail + 1; failed := failed || ' outsider_checked_out';
  exception when others then pass := pass + 1; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_t2, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    j := public.hasa_quiz_checkout(lower(v_code));
    r := public.hasa_quiz_checkout(v_code);
  exception when others then j := jsonb_build_object('err', sqlerrm); r := '{}'::jsonb; end;
  execute 'reset role';
  if upper(j->>'name') = 'STUDENT ONE' and (j->>'score')::numeric = 1 and not (j->>'already')::boolean and (r->>'already')::boolean then pass := pass + 1; else fail := fail + 1; failed := failed || ' checkout=' || j::text || ' [' || coalesce(diag, 'no diag') || ']'; end if;
  if exists (select 1 from public.hasa_audit_log where id > t0 and action = 'checked_out' and entity_id = sess and actor = v_t2) then pass := pass + 1; else fail := fail + 1; failed := failed || ' checkout_log'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_s1, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.hasa_quiz_results(sess);
  execute 'reset role';
  if (r->>'score')::numeric = 1 and r->>'checked_out_at' is not null and r->'checkout_code' = 'null'::jsonb then pass := pass + 1; else fail := fail + 1; failed := failed || ' results_after_checkout=' || r::text; end if;
  -- teacher review shows the student's version of the question and its key
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  r := public.hasa_quiz_results(sess);
  execute 'reset role';
  if r->'review'->0->>'prompt' = cur->>'prompt' and (r->'review'->0->'key'->>'value')::numeric = (select (variants->((it->>'v')::int)->>'value')::numeric from public.hasa_questions where id = v_qnum)
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' review_variant=' || (r->'review'->0)::text; end if;

  -- a quiz without check-out works as before
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct) values
    (v_course, v_lesson, 'mc', 'Pick B', '["a","b"]', '{"index":1}') returning id into v_qmc;
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, published) values (v_course, 'Open quiz', v_lesson, v_lesson, 5, true) returning id into v_quiz2;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_s3, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  sess := public.hasa_quiz_start(v_quiz2);   -- not gated: absent student may take it
  execute 'reset role';
  if (select checkout_code is null from public.hasa_quiz_sessions where id = sess) then pass := pass + 1; else fail := fail + 1; failed := failed || ' ungated_quiz'; end if;

  -- 1. teacher's "fixed" releases a hold
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_rev := public.hasa_review_flag(null, 'question', v_qmc, 'answer_key', 'serious', 'Key looks wrong', 'B is right, but…', true);
  execute 'reset role';
  if public.hasa_question_held(v_qmc) then pass := pass + 1; else fail := fail + 1; failed := failed || ' not_held'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.hasa_review_reply(v_rev, 'disagree', 'B is correct.');
  execute 'reset role';
  if public.hasa_question_held(v_qmc) then pass := pass + 1; else fail := fail + 1; failed := failed || ' disagree_released'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.hasa_review_reply(v_rev, 'fixed', 'Rechecked and fixed.');
  execute 'reset role';
  select status into st from public.hasa_reviews where id = v_rev;
  if not public.hasa_question_held(v_qmc) and st = 'teacher_replied' then pass := pass + 1; else fail := fail + 1; failed := failed || ' fixed_release status=' || st; end if;

  -- grants
  if not has_function_privilege('authenticated', 'public.hasa_new_code6()', 'execute') and not has_function_privilege('anon', 'public.hasa_attendance_check_in(text)', 'execute')
     and not has_table_privilege('authenticated', 'public.hasa_attendance', 'insert') and not has_table_privilege('anon', 'public.hasa_attendance_sessions', 'select')
     and has_function_privilege('authenticated', 'public.hasa_quiz_checkout(text)', 'execute') and not has_function_privilege('authenticated', 'public.hasa_quiz_finalize(uuid,text)', 'execute')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' grants'; end if;

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
