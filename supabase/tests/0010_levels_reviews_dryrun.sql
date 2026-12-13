-- Dry run for 0010_hasa_levels_reviews.sql (schema version: 0010). Run AFTER the migration text in the same transaction.
-- Fake users: a non-admin teacher with their own course, a student in it, an outsider teacher. Ends with an exception → rollback.
-- Last run 2026-12-13 against the live schema: TESTS: 29 passed, 0 failed (rolled back; no tables, role, column or test users left).
do $t$
declare
  v_admin uuid := (select id from public.hasa_profiles where platform_role = 'admin' order by created_at limit 1);
  v_me322 uuid := (select id from public.hasa_courses where code = 'ME 322L' order by created_at limit 1);
  v_t uuid := gen_random_uuid(); v_stu uuid := gen_random_uuid(); v_out uuid := gen_random_uuid();
  v_course uuid; v_week uuid; v_lesson uuid; v_q1 uuid; v_q2 uuid; v_quiz uuid; v_run uuid; v_f1 uuid; v_f2 uuid; v_f3 uuid; v_s uuid;
  n int; st text; items jsonb; t0 bigint;
  pass int := 0; fail int := 0; failed text := '';
begin
  select coalesce(max(id), 0) into t0 from public.hasa_audit_log;
  -- 1. levels
  if (select level from public.hasa_courses where id = v_me322) = 'college' and not exists (select 1 from public.hasa_courses where level <> 'college')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' existing_courses_not_college'; end if;
  begin update public.hasa_courses set level = 'grade-school' where id = v_me322; fail := fail + 1; failed := failed || ' bad_level_saved';
  exception when check_violation then pass := pass + 1; end;

  -- fixtures
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
  select '00000000-0000-0000-0000-000000000000', x.id, 'authenticated', 'authenticated', x.e, '', now(), '{"provider":"email","providers":["email"]}', '{"app":"hasa"}', now(), now(), '', '', '', ''
  from (values (v_t, 'dryrun.hsteacher@example.com'), (v_stu, 'dryrun.hsstudent@example.com'), (v_out, 'dryrun.othert@example.com')) as x(id, e);
  insert into public.hasa_profiles (id, email, full_name, platform_role) values
    (v_t, 'dryrun.hsteacher@example.com', 'HS Teacher', 'teacher'), (v_stu, 'dryrun.hsstudent@example.com', 'HS Student', 'student'),
    (v_out, 'dryrun.othert@example.com', 'Other Teacher', 'teacher');
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  insert into public.hasa_courses (code, title, level) values ('SCI 8', 'Science 8', 'jhs') returning id into v_course;
  insert into public.hasa_weeks (course_id, number, title, published) values (v_course, 1, 'Photosynthesis', true) returning id into v_week;
  insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published)
    values (v_week, v_course, 0, 'Ang Photosynthesis', '[{"id":"a","type":"text","md":"Plants make food."}]', true) returning id into v_lesson;
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct) values
    (v_course, v_lesson, 'mc', 'Where does photosynthesis happen?', '["Mitochondria","Chloroplast"]', '{"index":0}') returning id into v_q1;
  insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct) values
    (v_course, v_lesson, 'mc', 'What gas is released?', '["Oxygen","Nitrogen"]', '{"index":0}') returning id into v_q2;
  insert into public.hasa_quizzes (course_id, title, start_lesson_id, end_lesson_id, item_count, max_attempts, published)
    values (v_course, 'Quiz 1', v_lesson, v_lesson, 10, 5, true) returning id into v_quiz;
  execute 'reset role';
  insert into public.hasa_enrollments (course_id, user_id, status) values (v_course, v_stu, 'active');
  if (select level from public.hasa_courses where id = v_course) = 'jhs' then pass := pass + 1; else fail := fail + 1; failed := failed || ' jhs_level'; end if;

  -- 2. the daily review task, as hasa_reviewer (no signed-in user)
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role hasa_reviewer';
  v_run := public.hasa_review_run_start(null);
  select count(*) into n from public.hasa_review_changed_since(now() - interval '1 hour') c where c.course_id = v_course;
  if n = 3 then pass := pass + 1; else fail := fail + 1; failed := failed || ' changed_since=' || n; end if;
  v_f1 := public.hasa_review_flag(v_run, 'question', v_q1, 'answer_key', 'serious', 'Answer key looks wrong',
                                  'Photosynthesis happens in the chloroplast (choice B), but A is marked correct.', true);
  v_f2 := public.hasa_review_flag(v_run, 'lesson', v_lesson, 'accuracy', 'warning', 'Lesson is very short', null, true);  -- hold ignored on a lesson
  v_f3 := public.hasa_review_flag(v_run, 'question', v_q1, 'answer_key', 'serious', 'Still wrong', 'Second look: still A.', true); -- same item+category
  begin insert into public.hasa_lessons (week_id, course_id, position, title) values (v_week, v_course, 9, 'sneaky'); fail := fail + 1; failed := failed || ' reviewer_inserted_lesson';
  exception when insufficient_privilege then pass := pass + 1; end;
  begin update public.hasa_questions set correct = '{"index":1}' where id = v_q1; fail := fail + 1; failed := failed || ' reviewer_edited_question';
  exception when insufficient_privilege then pass := pass + 1; end;
  begin insert into public.hasa_reviews (course_id, question_id, category, summary) values (v_course, v_q2, 'other', 'direct'); fail := fail + 1; failed := failed || ' reviewer_direct_insert';
  exception when insufficient_privilege then pass := pass + 1; end;
  begin perform count(*) from public.hasa_enrollments; fail := fail + 1; failed := failed || ' reviewer_reads_enrollments';
  exception when insufficient_privilege then pass := pass + 1; end;
  begin perform count(*) from public.hasa_profiles; fail := fail + 1; failed := failed || ' reviewer_reads_profiles';
  exception when insufficient_privilege then pass := pass + 1; end;
  perform public.hasa_review_run_finish(v_run, 3, '3 items, 2 flags');
  execute 'reset role';
  if v_f3 = v_f1 and (select count(*) from public.hasa_review_messages where review_id = v_f1) = 1 then pass := pass + 1; else fail := fail + 1; failed := failed || ' duplicate_not_merged'; end if;
  if (select hold from public.hasa_reviews where id = v_f1) and not (select hold from public.hasa_reviews where id = v_f2) then pass := pass + 1; else fail := fail + 1; failed := failed || ' hold_flags'; end if;
  if (select created_by is null and run_id = v_run from public.hasa_reviews where id = v_f1) then pass := pass + 1; else fail := fail + 1; failed := failed || ' flag_author_run'; end if;
  if (select flags_raised = 2 and items_checked = 3 and finished_at is not null from public.hasa_review_runs where id = v_run) then pass := pass + 1; else fail := fail + 1; failed := failed || ' run_finish'; end if;
  if exists (select 1 from public.hasa_audit_log where id > t0 and action = 'review_flagged' and entity_id = v_f1 and actor is null) then pass := pass + 1; else fail := fail + 1; failed := failed || ' flag_not_logged'; end if;
  -- the content itself is untouched
  if (select correct->>'index' from public.hasa_questions where id = v_q1) = '0' then pass := pass + 1; else fail := fail + 1; failed := failed || ' content_changed'; end if;

  -- 3. hold keeps q1 out of the student's quiz
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_s := public.hasa_quiz_start(v_quiz);
  execute 'reset role';
  select s.items into items from public.hasa_quiz_sessions s where s.id = v_s;
  if jsonb_array_length(items) = 1 and items->0->>'q' = v_q2::text then pass := pass + 1; else fail := fail + 1; failed := failed || ' held_question_drawn=' || items::text; end if;
  -- student and other teacher can't see flags; student can't reply
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_reviews;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' student_sees_flags'; end if;
  begin perform public.hasa_review_reply(v_f1, 'comment', 'hi'); fail := fail + 1; failed := failed || ' student_replied';
  exception when others then pass := pass + 1; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_out, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_reviews where course_id = v_course;
  if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' other_teacher_sees_flags'; end if;
  execute 'reset role';

  -- 4. the course's teacher sees both flags, replies 'fixed'; still held; can't decide or write flags directly
  perform set_config('request.jwt.claims', json_build_object('sub', v_t, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select count(*) into n from public.hasa_reviews where course_id = v_course;
  if n = 2 then pass := pass + 1; else fail := fail + 1; failed := failed || ' teacher_sees=' || n; end if;
  update public.hasa_questions set correct = '{"index":1}' where id = v_q1;   -- the teacher fixes their own key
  perform public.hasa_review_reply(v_f1, 'fixed', 'Corrected the key to B. Thanks!');
  select status into st from public.hasa_reviews where id = v_f1;
  if st = 'teacher_replied' then pass := pass + 1; else fail := fail + 1; failed := failed || ' reply_status=' || st; end if;
  begin perform public.hasa_review_decide(v_f1, 'resolved', 'self-approve'); fail := fail + 1; failed := failed || ' teacher_decided';
  exception when others then pass := pass + 1; end;
  begin perform public.hasa_review_flag(null, 'question', v_q2, 'other', 'info', 'x', null, false); fail := fail + 1; failed := failed || ' teacher_flagged';
  exception when others then pass := pass + 1; end;
  begin update public.hasa_reviews set status = 'resolved' where id = v_f1; get diagnostics n = row_count;
    if n = 0 then pass := pass + 1; else fail := fail + 1; failed := failed || ' teacher_updated_flag'; end if;
  exception when insufficient_privilege then pass := pass + 1; end;
  execute 'reset role';
  if public.hasa_question_held(v_q1) then pass := pass + 1; else fail := fail + 1; failed := failed || ' hold_lifted_by_reply'; end if;

  -- 5. admin resolves → hold lifted; logged
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.hasa_review_decide(v_f1, 'resolved', 'Key corrected, confirmed.');
  select count(*) into n from public.hasa_review_messages where review_id = v_f1;
  execute 'reset role';
  if not public.hasa_question_held(v_q1) and n = 3 then pass := pass + 1; else fail := fail + 1; failed := failed || ' resolve held=' || public.hasa_question_held(v_q1)::text || ' msgs=' || n; end if;
  if (select count(*) from public.hasa_audit_log where id > t0 and entity_id = v_f1 and action in ('review_flagged', 'review_teacher_replied', 'review_resolved')) = 3
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' review_audit_trail'; end if;
  -- the next quiz attempt can draw q1 again
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.hasa_quiz_sessions set submitted_at = now() where id = v_s;  -- not allowed for students; expect 0 rows (no update policy)
  execute 'reset role';
  update public.hasa_quiz_sessions set submitted_at = now(), finalized_by = 'completed' where id = v_s;
  perform set_config('request.jwt.claims', json_build_object('sub', v_stu, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_s := public.hasa_quiz_start(v_quiz);
  execute 'reset role';
  select jsonb_array_length(s.items) into n from public.hasa_quiz_sessions s where s.id = v_s;
  if n = 2 then pass := pass + 1; else fail := fail + 1; failed := failed || ' after_resolve_items=' || n; end if;

  -- 6. grants
  if not has_function_privilege('anon', 'public.hasa_review_reply(uuid,text,text)', 'execute') and not has_table_privilege('anon', 'public.hasa_reviews', 'select')
     and not has_function_privilege('authenticated', 'public.hasa_question_held(uuid)', 'execute')
     and not has_table_privilege('hasa_reviewer', 'public.hasa_reviews', 'insert')
  then pass := pass + 1; else fail := fail + 1; failed := failed || ' grants'; end if;

  raise exception 'TESTS: % passed, % failed.%  (dry run: everything rolled back)', pass, fail, coalesce(nullif(failed, ''), '');
end $t$;
