-- Dry run for migration 0007 (gradebook). Self-rolling-back: it builds fixtures, checks hasa_gradebook(), prints one
-- result line, then RAISEs to undo everything. Run it AFTER 0007 is applied, against the live schema.
--   Covers: best-of-attempts, missed quiz = excused (excluded from the average), manual score overrides / fills a component.
-- Run:  wrap in a transaction in the SQL editor if your client doesn't; the final RAISE rolls it back regardless.

do $$
declare
  teacher uuid := gen_random_uuid();
  sA uuid := gen_random_uuid();
  sB uuid := gen_random_uuid();
  cid uuid := gen_random_uuid();
  wid uuid := gen_random_uuid();
  l1 uuid := gen_random_uuid();
  l2 uuid := gen_random_uuid();
  qz uuid := gen_random_uuid();
  pass int := 0; fail int := 0;
  r record;
  function_result numeric;
begin
  -- act as the teacher so hasa_is_teacher_of() passes inside hasa_gradebook()
  perform set_config('request.jwt.claim.sub', teacher::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', teacher)::text, true);

  -- identities (app=hasa so Chainage's handle_new_user skips them)
  insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values ('00000000-0000-0000-0000-000000000000', teacher, 'authenticated', 'authenticated', 'gb-teacher@example.invalid', '{"provider":"email"}', '{"app":"hasa"}', now(), now()),
         ('00000000-0000-0000-0000-000000000000', sA, 'authenticated', 'authenticated', 'gb-a@example.invalid', '{"provider":"email"}', '{"app":"hasa"}', now(), now()),
         ('00000000-0000-0000-0000-000000000000', sB, 'authenticated', 'authenticated', 'gb-b@example.invalid', '{"provider":"email"}', '{"app":"hasa"}', now(), now());
  insert into public.hasa_profiles (id, email, first_name, last_name, platform_role) values
    (teacher, 'gb-teacher@example.invalid', 'Tea', 'Cher', 'teacher'),
    (sA, 'gb-a@example.invalid', 'Ann', 'Alpha', 'student'),
    (sB, 'gb-b@example.invalid', 'Ben', 'Bravo', 'student');

  -- course with a 1-term scheme: c1 (quiz-fed, 70%) + c2 (manual, 30%)
  insert into public.hasa_courses (id, owner_id, code, title, join_code, grading) values (
    cid, teacher, 'GBTEST', 'Gradebook dry run', 'GBTST1',
    '{"final_mode":"average","terms":[{"id":"T1","name":"Prelim","weight":100,"components":[
        {"id":"c1","name":"Quizzes","weight":70},{"id":"c2","name":"Exam","weight":30}]}]}'::jsonb
  );
  insert into public.hasa_enrollments (course_id, user_id, status) values (cid, sA, 'active'), (cid, sB, 'active');

  insert into public.hasa_weeks (id, course_id, number, published) values (wid, cid, 1, true);
  insert into public.hasa_lessons (id, week_id, course_id, position, published) values (l1, wid, cid, 0, true), (l2, wid, cid, 1, true);

  -- a published quiz feeding component c1
  insert into public.hasa_quizzes (id, course_id, title, start_lesson_id, end_lesson_id, term, component_id, published)
  values (qz, cid, 'Quiz 1', l1, l2, 'Prelim', 'c1', true);

  -- Student A: two attempts (80% then 90%); best (90) should win
  insert into public.hasa_quiz_sessions (quiz_id, user_id, attempt_no, items, score, total, submitted_at, finalized_by)
  values (qz, sA, 1, '[]'::jsonb, 8, 10, now(), 'completed'),
         (qz, sA, 2, '[]'::jsonb, 9, 10, now(), 'completed');
  -- Student B: no session for the quiz (missed = excused)

  -- Manual marks: A's exam (c2) = 85; B's quizzes (c1) filled by hand = 70 (B missed the quiz)
  insert into public.hasa_grades (course_id, user_id, component_id, score) values
    (cid, sA, 'c2', 85), (cid, sB, 'c1', 70);

  -- ---- checks ----
  -- A / c1: best quiz = 90, 1 counted, no manual, effective 90
  select * into r from public.hasa_gradebook(cid) where user_id = sA and component_id = 'c1';
  if r.quiz_avg = 90 and r.quizzes_counted = 1 and r.manual_score is null and r.effective = 90 and r.quizzes_total = 1
    then pass := pass + 1; else fail := fail + 1; raise notice 'A/c1 wrong: %', row_to_json(r); end if;

  -- A / c2: manual 85, no quiz, effective 85
  select * into r from public.hasa_gradebook(cid) where user_id = sA and component_id = 'c2';
  if r.manual_score = 85 and r.quiz_avg is null and r.effective = 85 and r.quizzes_total = 0
    then pass := pass + 1; else fail := fail + 1; raise notice 'A/c2 wrong: %', row_to_json(r); end if;

  -- B / c1: missed quiz (excused) but manual 70 fills it -> effective 70, 0 counted
  select * into r from public.hasa_gradebook(cid) where user_id = sB and component_id = 'c1';
  if r.manual_score = 70 and r.quiz_avg is null and r.quizzes_counted = 0 and r.effective = 70
    then pass := pass + 1; else fail := fail + 1; raise notice 'B/c1 wrong: %', row_to_json(r); end if;

  -- B / c2: nothing entered -> effective null
  select * into r from public.hasa_gradebook(cid) where user_id = sB and component_id = 'c2';
  if r.manual_score is null and r.quiz_avg is null and r.effective is null
    then pass := pass + 1; else fail := fail + 1; raise notice 'B/c2 wrong: %', row_to_json(r); end if;

  -- row count: 2 students x 2 components = 4
  select count(*) into function_result from public.hasa_gradebook(cid);
  if function_result = 4 then pass := pass + 1; else fail := fail + 1; raise notice 'row count wrong: %', function_result; end if;

  -- non-teacher sees nothing
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  select count(*) into function_result from public.hasa_gradebook(cid);
  if function_result = 0 then pass := pass + 1; else fail := fail + 1; raise notice 'guard leaked % rows', function_result; end if;

  raise exception 'TESTS: % passed, % failed (rolled back)', pass, fail;
end $$;
