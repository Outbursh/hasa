-- 0017 Hasa: written (typed-answer) quiz questions, checked overnight by the daily review and confirmed by the teacher.
-- Earl, 2026-12-14: "is it possible to include auto checking feature through AI included on our daily check every 135am?"
-- and "checking and having results by the next day is already a good way to automate".
-- Target: Supabase project ryanmyywhrcdgdbdzwup (shared with Chainage, which Earl no longer uses). Chainage tables are not touched.
-- REQUIRES 0011 (Stage C) first: the quiz functions below are 0011's versions with written items added.
--
-- 1. hasa_questions.kind gains 'written'. correct = {model: text (1..4000), rubric: text (0..4000)}, no choices.
--    Written questions can't be practice questions (practice is checked instantly, written answers aren't).
-- 2. hasa_quiz_answer: written answers may be up to 4000 characters (others stay at 200).
--    hasa_quiz_start: no AI-trap note on written items.
-- 3. hasa_written_marks: one row per written answer in a finished attempt. On finish (hasa_quiz_finalize) the item counts
--    toward the total but scores 0 until confirmed; a blank or late answer is confirmed at 0 straight away.
--    status: waiting → suggested (the daily review's score and reason) → confirmed (the teacher's score; the only one that counts).
-- 4. Daily review (role hasa_reviewer): hasa_review_written_pending() lists waiting answers with the question, model answer,
--    rubric and points, WITHOUT the student's name; hasa_review_written_suggest(run, mark, points, reason) saves a suggestion.
--    It cannot confirm or change a score.
-- 5. Teacher: hasa_written_queue(course, quiz) lists answers to confirm; hasa_written_confirm(mark, points, note) sets the
--    score (or changes it later), updates the attempt's score and logs it. The gradebook uses the attempt score as before.
-- 6. hasa_quiz_results / hasa_quiz_student_list show what's still waiting; students see a written item's score and the
--    reason only once the teacher has confirmed it.
--
-- Rollback (reverse order): drop function hasa_written_confirm, hasa_written_queue, hasa_review_written_suggest,
--   hasa_review_written_pending, hasa_written_recount; re-create hasa_quiz_start, hasa_quiz_finalize, hasa_quiz_results,
--   hasa_quiz_student_list from 0011 and hasa_quiz_answer, hasa_question_ok from 0003; drop table hasa_written_marks;
--   alter table hasa_quiz_sessions drop column written_pending; alter table hasa_questions drop constraint
--   hasa_questions_written_not_practice, and put back check (kind in ('mc','numeric')) after removing written questions.

-- 1 ----------------------------------------------------------------------------------------------------------------
create or replace function public.hasa_question_ok(p_kind text, p_choices jsonb, p_correct jsonb) returns boolean
language sql immutable set search_path = public as $$
  select case p_kind
    when 'mc' then jsonb_typeof(p_choices) = 'array' and jsonb_array_length(p_choices) between 2 and 6
                   and not exists (select 1 from jsonb_array_elements(p_choices) x where jsonb_typeof(x) <> 'string' or length(x #>> '{}') not between 1 and 500)
                   and jsonb_typeof(p_correct->'index') = 'number'
                   and (p_correct->>'index')::int between 0 and jsonb_array_length(p_choices) - 1
    when 'numeric' then jsonb_typeof(p_correct->'value') = 'number' and jsonb_typeof(p_correct->'tol') = 'number'
                   and (p_correct->>'tol')::numeric >= 0 and coalesce(p_correct->>'tol_type', 'pct') in ('pct', 'abs')
    when 'written' then jsonb_typeof(p_choices) = 'array' and jsonb_array_length(p_choices) = 0
                   and jsonb_typeof(p_correct->'model') = 'string' and length(trim(p_correct->>'model')) between 1 and 4000
                   and coalesce(jsonb_typeof(p_correct->'rubric'), 'string') = 'string' and length(coalesce(p_correct->>'rubric', '')) <= 4000
    else false end;
$$;

alter table public.hasa_questions drop constraint if exists hasa_questions_kind_check;
alter table public.hasa_questions add constraint hasa_questions_kind_check check (kind in ('mc', 'numeric', 'written'));
alter table public.hasa_questions drop constraint if exists hasa_questions_written_not_practice;
alter table public.hasa_questions add constraint hasa_questions_written_not_practice check (not (kind = 'written' and practice));

-- 3 (table first: the engine below writes to it) ---------------------------------------------------------------------
alter table public.hasa_quiz_sessions add column if not exists written_pending int not null default 0;

create table if not exists public.hasa_written_marks (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.hasa_quiz_sessions(id) on delete cascade,
  item_index int not null,
  question_id uuid references public.hasa_questions(id) on delete set null,
  course_id uuid not null references public.hasa_courses(id) on delete cascade,
  answer text check (answer is null or length(answer) <= 4000),
  max_points numeric not null check (max_points > 0),
  status text not null default 'waiting' check (status in ('waiting', 'suggested', 'confirmed')),
  suggested_points numeric,
  suggested_reason text check (suggested_reason is null or length(suggested_reason) <= 600),
  suggested_at timestamptz,
  run_id uuid references public.hasa_review_runs(id) on delete set null,
  final_points numeric,
  teacher_note text check (teacher_note is null or length(teacher_note) <= 600),
  confirmed_by uuid references public.hasa_profiles(id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (session_id, item_index),
  check (suggested_points is null or suggested_points between 0 and max_points),
  check (final_points is null or final_points between 0 and max_points),
  check ((status = 'confirmed') = (final_points is not null))
);
alter table public.hasa_written_marks enable row level security;
create index if not exists hasa_written_marks_course_idx on public.hasa_written_marks(course_id) where status <> 'confirmed';
create index if not exists hasa_written_marks_waiting_idx on public.hasa_written_marks(created_at) where status = 'waiting';
-- teachers read their course's marks; nobody writes directly (functions only); students go through hasa_quiz_results
drop policy if exists hasa_written_marks_teacher on public.hasa_written_marks;
create policy hasa_written_marks_teacher on public.hasa_written_marks for select to authenticated using (public.hasa_is_teacher_of(course_id));
revoke all on public.hasa_written_marks from anon;
revoke insert, update, delete, truncate, references, trigger on public.hasa_written_marks from authenticated;

-- 2 ----------------------------------------------------------------------------------------------------------------
-- Submit the answer for item p_index and move on. Late answers are kept but score zero. (0003 + longer written answers)
create or replace function public.hasa_quiz_answer(p_session uuid, p_index int, p_answer text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.hasa_quiz_sessions; it jsonb; late boolean; v_kind text;
begin
  select * into s from public.hasa_quiz_sessions where id = p_session for update;
  if not found or s.user_id <> auth.uid() then raise exception 'not_allowed'; end if;
  if s.submitted_at is not null then return jsonb_build_object('done', true); end if;
  if p_index <> s.cur_index then return public.hasa_quiz_current(p_session); end if;   -- stale/duplicate submit
  it := s.items->s.cur_index;
  select kind into v_kind from public.hasa_questions where id = (it->>'q')::uuid;
  if p_answer is not null and length(p_answer) > (case when v_kind = 'written' then 4000 else 200 end) then raise exception 'invalid_payload'; end if;
  late := now() > s.item_started_at + make_interval(secs => (it->>'seconds')::int + 5)   -- 5 s grace for network
          or (s.deadline is not null and now() > s.deadline + interval '5 seconds');
  update public.hasa_quiz_sessions
     set answers = answers || jsonb_build_object('i', p_index, 'a', p_answer, 'at', now(), 'late', late),
         cur_index = cur_index + 1, item_started_at = now()
   where id = p_session;
  if s.cur_index + 1 >= jsonb_array_length(s.items) then
    perform public.hasa_quiz_finalize(p_session, 'completed');
    return jsonb_build_object('done', true);
  end if;
  return public.hasa_quiz_current(p_session);
end $$;

-- Start (or resume) an attempt (0011 + no trap note on written items).
create or replace function public.hasa_quiz_start(p_quiz uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare qz public.hasa_quizzes; s_id uuid; n_attempt int; items jsonb := '[]'::jsonb; q public.hasa_questions;
        ord jsonb; trap jsonb; nchoices int; wrong int[]; perm int[]; available int; v int; val numeric;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into qz from public.hasa_quizzes where id = p_quiz;
  if not found or not qz.published or not public.hasa_is_member_of(qz.course_id) then raise exception 'quiz_not_available'; end if;
  if not exists (select 1 from public.hasa_enrollments e where e.course_id = qz.course_id and e.user_id = auth.uid() and e.status = 'active')
     and not public.hasa_is_teacher_of(qz.course_id) then raise exception 'quiz_not_available'; end if;
  select id into s_id from public.hasa_quiz_sessions where quiz_id = p_quiz and user_id = auth.uid() and submitted_at is null order by started_at desc limit 1;
  if s_id is not null then return s_id; end if;
  if qz.opens_at is not null and now() < qz.opens_at then raise exception 'quiz_not_open_yet'; end if;
  if qz.closes_at is not null and now() > qz.closes_at then raise exception 'quiz_closed'; end if;
  if qz.attendance_session_id is not null and not public.hasa_is_teacher_of(qz.course_id)
     and not exists (select 1 from public.hasa_attendance a where a.session_id = qz.attendance_session_id and a.user_id = auth.uid()
                     and a.status in ('present', 'late', 'excused')) then
    raise exception 'not_present';
  end if;
  if coalesce(public.hasa_quiz_attempts_left(p_quiz, auth.uid()), 0) <= 0 then raise exception 'no_attempts_left'; end if;
  select count(*) into available from public.hasa_questions qq where qq.active and not public.hasa_question_held(qq.id) and qq.lesson_id in (select lesson_id from public.hasa_quiz_lessons(p_quiz));
  if available = 0 then raise exception 'no_questions'; end if;
  for q in
    select qq.* from public.hasa_questions qq
    where qq.active and not public.hasa_question_held(qq.id) and qq.lesson_id in (select lesson_id from public.hasa_quiz_lessons(p_quiz))
    order by random() limit qz.item_count
  loop
    ord := null; trap := null; v := null;
    if q.kind = 'mc' then
      nchoices := jsonb_array_length(q.choices);
      select array_agg(g order by random()) into perm from generate_series(0, nchoices - 1) g;
      ord := to_jsonb(perm);
      if qz.trap_enabled then
        select array_agg(pos - 1) into wrong from unnest(perm) with ordinality as u(orig, pos) where orig <> (q.correct->>'index')::int;
        trap := to_jsonb((wrong[1 + floor(random() * array_length(wrong, 1))::int])::text);
      end if;
    elsif q.kind = 'numeric' then
      if jsonb_array_length(q.variants) > 0 then
        v := floor(random() * jsonb_array_length(q.variants))::int;
        val := (q.variants->v->>'value')::numeric;
      else
        val := (q.correct->>'value')::numeric;
      end if;
      if qz.trap_enabled then
        trap := to_jsonb(trim(to_char(round(val * (case when random() < 0.5 then 1.25 else 0.8 end), 2), 'FM999999999990.99')));
      end if;
    end if;   -- written: no choices, no versions, no trap note
    -- brackets matter: array || object || object would append the 'v' object as a separate item
    items := items || (jsonb_build_object('q', q.id, 'order', ord, 'trap', trap, 'seconds', coalesce(q.seconds, qz.item_seconds))
                       || case when v is null then '{}'::jsonb else jsonb_build_object('v', v) end);
  end loop;
  select coalesce(max(attempt_no), 0) + 1 into n_attempt from public.hasa_quiz_sessions where quiz_id = p_quiz and user_id = auth.uid();
  insert into public.hasa_quiz_sessions (quiz_id, user_id, attempt_no, items, deadline, item_started_at)
  values (p_quiz, auth.uid(), n_attempt, items,
          case when qz.time_limit_minutes is null then null else now() + make_interval(mins => qz.time_limit_minutes) end, now())
  returning id into s_id;
  return s_id;
end $$;

-- Grade and close a session (0011 + written items: counted in the total, 0 until confirmed).
create or replace function public.hasa_quiz_finalize(p_session uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.hasa_quiz_sessions; it jsonb; i int := 0; q public.hasa_questions; a jsonb; ans text; orig text;
        res jsonb := '[]'::jsonb; sc numeric := 0; tot numeric := 0; traps int := 0; ok boolean; v_code text; tries int := 0; v_checkout boolean;
        v_course uuid; v_pending int := 0; v_blank boolean;
begin
  select * into s from public.hasa_quiz_sessions where id = p_session for update;
  if not found or s.submitted_at is not null then return; end if;
  select course_id, require_checkout into v_course, v_checkout from public.hasa_quizzes where id = s.quiz_id;
  for it in select * from jsonb_array_elements(s.items) loop
    select * into q from public.hasa_questions where id = (it->>'q')::uuid;
    if q.id is not null and it ? 'v' and q.variants->((it->>'v')::int) is not null then
      q.correct := jsonb_set(q.correct, '{value}', q.variants->((it->>'v')::int)->'value');
    end if;
    select x into a from jsonb_array_elements(s.answers) x where (x->>'i')::int = i order by (x->>'at') desc limit 1;
    ans := case when a is null or coalesce((a->>'late')::boolean, false) then null else a->>'a' end;
    tot := tot + coalesce(q.points, 1);
    if q.kind = 'written' then
      -- blank or late: nothing to check, confirmed at 0 now; otherwise it waits for the overnight check and the teacher
      v_blank := ans is null or trim(ans) = '';
      insert into public.hasa_written_marks (session_id, item_index, question_id, course_id, answer, max_points, status,
                                             final_points, teacher_note, confirmed_at)
      values (s.id, i, q.id, v_course, left(a->>'a', 4000), q.points, case when v_blank then 'confirmed' else 'waiting' end,
              case when v_blank then 0 end,
              case when not v_blank then null when a is not null and coalesce((a->>'late')::boolean, false) then 'Answered after the time ran out.' else 'No answer.' end,
              case when v_blank then now() end)
      on conflict (session_id, item_index) do nothing;
      if not v_blank then v_pending := v_pending + 1; end if;
      res := res || jsonb_build_object('i', i, 'correct', false, 'points', 0, 'written', true, 'pending', not v_blank);
    else
      orig := ans;
      if q.kind = 'mc' and ans ~ '^\d+$' and jsonb_typeof(it->'order') = 'array' and ans::int < jsonb_array_length(it->'order') then
        orig := (it->'order'->>(ans::int))::text;
      end if;
      ok := q.id is not null and public.hasa_quiz_grade_item(q, orig);
      if it->>'trap' is not null and ans is not null and trim(ans) = it->>'trap' then traps := traps + 1; end if;
      if ok then sc := sc + q.points; end if;
      res := res || jsonb_build_object('i', i, 'correct', ok, 'points', case when ok then q.points else 0 end);
    end if;
    i := i + 1;
  end loop;
  if coalesce(v_checkout, false) then
    loop
      v_code := public.hasa_new_code6();
      exit when not exists (select 1 from public.hasa_quiz_sessions where checkout_code = v_code) or tries > 20;
      tries := tries + 1;
    end loop;
  end if;
  update public.hasa_quiz_sessions
     set results = res, score = sc, total = tot, trap_hits = traps, submitted_at = now(),
         finalized_by = coalesce(p_reason, 'completed'), checkout_code = v_code, written_pending = v_pending
   where id = p_session;
end $$;

-- Re-add an attempt's score after a written mark is confirmed (internal).
create or replace function public.hasa_written_recount(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.hasa_quiz_sessions; r jsonb; m public.hasa_written_marks; res jsonb := '[]'::jsonb; sc numeric := 0;
begin
  select * into s from public.hasa_quiz_sessions where id = p_session for update;
  if not found or s.results is null then return; end if;
  for r in select * from jsonb_array_elements(s.results) loop
    if coalesce((r->>'written')::boolean, false) then
      select * into m from public.hasa_written_marks where session_id = p_session and item_index = (r->>'i')::int;
      if m.status = 'confirmed' then
        r := r || jsonb_build_object('points', m.final_points, 'correct', m.final_points >= m.max_points, 'pending', false);
      else
        r := r || jsonb_build_object('points', 0, 'correct', false, 'pending', true);
      end if;
    end if;
    sc := sc + coalesce((r->>'points')::numeric, 0);
    res := res || r;
  end loop;
  update public.hasa_quiz_sessions
     set results = res, score = sc,
         written_pending = (select count(*) from public.hasa_written_marks where session_id = p_session and status <> 'confirmed')
   where id = p_session;
end $$;

-- 4 ----------------------------------------------------------------------------------------------------------------
-- Waiting written answers for the daily review. No student names or ids: only what's needed to check the answer.
create or replace function public.hasa_review_written_pending(p_limit int default 200)
returns table (mark_id uuid, course_code text, course_level text, quiz_title text, lesson_title text, question_prompt text,
               model_answer text, rubric text, max_points numeric, answer text, submitted_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, c.code, c.level, z.title, l.title, q.prompt, q.correct->>'model', coalesce(q.correct->>'rubric', ''), m.max_points,
         m.answer, s.submitted_at
    from public.hasa_written_marks m
    join public.hasa_quiz_sessions s on s.id = m.session_id
    join public.hasa_quizzes z on z.id = s.quiz_id
    join public.hasa_courses c on c.id = m.course_id
    join public.hasa_questions q on q.id = m.question_id
    left join public.hasa_lessons l on l.id = q.lesson_id
   where public.hasa_is_reviewer() and m.status = 'waiting' and not c.archived
   order by m.created_at
   limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;

-- The daily review's suggestion for one waiting answer. It never sets the score that counts.
create or replace function public.hasa_review_written_suggest(p_run uuid, p_mark uuid, p_points numeric, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare m public.hasa_written_marks;
begin
  if not public.hasa_is_reviewer() then raise exception 'not_allowed'; end if;
  select * into m from public.hasa_written_marks where id = p_mark for update;
  if not found then raise exception 'not_found'; end if;
  if m.status <> 'waiting' then raise exception 'already_checked'; end if;
  if p_points is null or p_points < 0 or p_points > m.max_points then raise exception 'invalid_points'; end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then raise exception 'reason_required'; end if;
  update public.hasa_written_marks
     set status = 'suggested', suggested_points = least(m.max_points, round(round(p_points * 2) / 2, 1)), suggested_reason = left(trim(p_reason), 600),
         suggested_at = now(), run_id = p_run
   where id = p_mark;
end $$;

-- 5 ----------------------------------------------------------------------------------------------------------------
-- Written answers for the teacher: not yet confirmed (default) or all, for one quiz or the whole course.
create or replace function public.hasa_written_queue(p_course uuid, p_quiz uuid default null, p_all boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.hasa_is_teacher_of(p_course) then raise exception 'not_allowed'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', m.id, 'session_id', m.session_id, 'item_index', m.item_index, 'status', m.status,
             'student', public.hasa_person(s.user_id), 'attempt_no', s.attempt_no, 'quiz_id', z.id, 'quiz', z.title,
             'question_id', m.question_id, 'prompt', q.prompt, 'model', q.correct->>'model', 'rubric', q.correct->>'rubric',
             'answer', m.answer, 'max_points', m.max_points,
             'suggested_points', m.suggested_points, 'suggested_reason', m.suggested_reason, 'suggested_at', m.suggested_at,
             'final_points', m.final_points, 'teacher_note', m.teacher_note, 'confirmed_at', m.confirmed_at,
             'confirmed_by', public.hasa_person(m.confirmed_by), 'submitted_at', s.submitted_at)
           order by (m.status = 'confirmed'), (m.status = 'waiting'), z.title, m.question_id, s.submitted_at)
      from public.hasa_written_marks m
      join public.hasa_quiz_sessions s on s.id = m.session_id
      join public.hasa_quizzes z on z.id = s.quiz_id
      left join public.hasa_questions q on q.id = m.question_id
     where m.course_id = p_course and (p_quiz is null or z.id = p_quiz) and (p_all or m.status <> 'confirmed')), '[]'::jsonb);
end $$;

-- The teacher's score for a written answer (also to change it later). Updates the attempt's score and the change log.
create or replace function public.hasa_written_confirm(p_mark uuid, p_points numeric, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.hasa_written_marks; s public.hasa_quiz_sessions; v_title text;
begin
  select * into m from public.hasa_written_marks where id = p_mark for update;
  if not found or not public.hasa_is_teacher_of(m.course_id) then raise exception 'not_allowed'; end if;
  if p_points is null or p_points < 0 or p_points > m.max_points then raise exception 'invalid_points'; end if;
  update public.hasa_written_marks
     set status = 'confirmed', final_points = p_points,
         teacher_note = nullif(left(trim(coalesce(p_note, '')), 600), ''), confirmed_by = auth.uid(), confirmed_at = now()
   where id = p_mark;
  perform public.hasa_written_recount(m.session_id);
  select * into s from public.hasa_quiz_sessions where id = m.session_id;
  select title into v_title from public.hasa_quizzes where id = s.quiz_id;
  perform public.hasa_audit_write(m.course_id, 'quiz_session', s.id, 'written_marked',
    jsonb_build_object('student', public.hasa_person(s.user_id), 'quiz', v_title, 'attempt', s.attempt_no, 'item', m.item_index + 1,
                       'points', p_points, 'of', m.max_points, 'suggested', m.suggested_points, 'before', m.final_points,
                       'score', s.score, 'total', s.total));
  return jsonb_build_object('score', s.score, 'total', s.total, 'written_pending', s.written_pending);
end $$;

-- 6 ----------------------------------------------------------------------------------------------------------------
-- Result for the student (own session) or a teacher (0011 + written items).
create or replace function public.hasa_quiz_results(p_session uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s public.hasa_quiz_sessions; qz public.hasa_quizzes; teacher boolean; review jsonb := null; it jsonb; i int := 0; q public.hasa_questions;
        a jsonb; r jsonb; ch jsonb; k int; v_prompt text; m public.hasa_written_marks;
begin
  select * into s from public.hasa_quiz_sessions where id = p_session;
  if not found then raise exception 'not_allowed'; end if;
  select * into qz from public.hasa_quizzes where id = s.quiz_id;
  teacher := public.hasa_is_teacher_of(qz.course_id);
  if s.user_id <> auth.uid() and not teacher then raise exception 'not_allowed'; end if;
  if s.submitted_at is null then return jsonb_build_object('done', false); end if;
  -- check-out required and not done: the student sees only the code to show the teacher
  if not teacher and s.checkout_code is not null and s.checked_out_at is null then
    return jsonb_build_object('done', true, 'checkout_required', true, 'checkout_code', s.checkout_code,
      'finalized_by', s.finalized_by, 'submitted_at', s.submitted_at);
  end if;
  if qz.review_released or teacher then
    review := '[]'::jsonb;
    for it in select * from jsonb_array_elements(s.items) loop
      select * into q from public.hasa_questions where id = (it->>'q')::uuid;
      v_prompt := q.prompt;
      if q.id is not null and it ? 'v' and q.variants->((it->>'v')::int) is not null then
        q.correct := jsonb_set(q.correct, '{value}', q.variants->((it->>'v')::int)->'value');
        v_prompt := q.variants->((it->>'v')::int)->>'prompt';
      end if;
      select x into a from jsonb_array_elements(s.answers) x where (x->>'i')::int = i order by (x->>'at') desc limit 1;
      select x into r from jsonb_array_elements(s.results) x where (x->>'i')::int = i limit 1;
      ch := '[]'::jsonb;
      if q.kind = 'mc' then
        for k in 0 .. jsonb_array_length(it->'order') - 1 loop ch := ch || to_jsonb(q.choices->>((it->'order'->>k)::int)); end loop;
      end if;
      m := null;
      if q.kind = 'written' then
        select * into m from public.hasa_written_marks where session_id = s.id and item_index = i;
      end if;
      -- brackets matter: array || object || object would append the written fields as a separate item
      review := review || (jsonb_build_object(
        'i', i, 'kind', q.kind, 'prompt', v_prompt, 'choices', ch, 'answer', a->>'a', 'late', coalesce((a->>'late')::boolean, false),
        'correct', coalesce((r->>'correct')::boolean, false), 'points', q.points,
        'key', case when q.kind = 'mc' then to_jsonb((select pos - 1 from jsonb_array_elements_text(it->'order') with ordinality u(v, pos) where v::int = (q.correct->>'index')::int))
                    when q.kind = 'written' and not teacher then jsonb_build_object('model', q.correct->>'model')
                    else q.correct end,
        'explanation', q.explanation,
        'trap_hit', it->>'trap' is not null and a->>'a' is not null and trim(a->>'a') = it->>'trap')
        || case when q.kind <> 'written' then '{}'::jsonb else jsonb_build_object(
             'mark_id', case when teacher then m.id end,
             'status', m.status,
             'awarded', m.final_points,
             'note', case when m.status = 'confirmed' then m.teacher_note end,
             'suggested_points', case when teacher then m.suggested_points end,
             'suggested_reason', case when teacher or m.status = 'confirmed' then m.suggested_reason end) end);
      i := i + 1;
    end loop;
  end if;
  return jsonb_build_object('done', true, 'score', s.score, 'total', s.total, 'finalized_by', s.finalized_by,
    'leaves', s.leaves, 'submitted_at', s.submitted_at, 'started_at', s.started_at, 'review', review,
    'written_pending', s.written_pending,
    'trap_hits', case when teacher then s.trap_hits else null end,
    'checkout_code', case when teacher then s.checkout_code end, 'checked_out_at', s.checked_out_at);
end $$;

create or replace function public.hasa_quiz_student_list(p_course uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', q.id, 'title', q.title, 'term', q.term, 'item_count', q.item_count, 'item_seconds', q.item_seconds,
    'time_limit_minutes', q.time_limit_minutes, 'max_leaves', q.max_leaves, 'opens_at', q.opens_at, 'closes_at', q.closes_at,
    'from', (select title from public.hasa_lessons where id = q.start_lesson_id),
    'to', (select title from public.hasa_lessons where id = q.end_lesson_id),
    'attempts_left', public.hasa_quiz_attempts_left(q.id, auth.uid()),
    'in_progress', (select id from public.hasa_quiz_sessions s where s.quiz_id = q.id and s.user_id = auth.uid() and s.submitted_at is null limit 1),
    'last_session', (select id from public.hasa_quiz_sessions s where s.quiz_id = q.id and s.user_id = auth.uid() and s.submitted_at is not null order by s.submitted_at desc limit 1),
    'best', (select max(s.score) from public.hasa_quiz_sessions s where s.quiz_id = q.id and s.user_id = auth.uid() and s.submitted_at is not null
               and (s.checkout_code is null or s.checked_out_at is not null)),
    'total', (select max(s.total) from public.hasa_quiz_sessions s where s.quiz_id = q.id and s.user_id = auth.uid() and s.submitted_at is not null),
    'written_pending', (select coalesce(sum(s.written_pending), 0) from public.hasa_quiz_sessions s where s.quiz_id = q.id and s.user_id = auth.uid()
                          and s.submitted_at is not null),
    'requires_attendance', q.attendance_session_id is not null,
    'attendance_title', (select title || ' (' || held_on || ')' from public.hasa_attendance_sessions where id = q.attendance_session_id),
    'present', q.attendance_session_id is null or exists (select 1 from public.hasa_attendance a where a.session_id = q.attendance_session_id
                 and a.user_id = auth.uid() and a.status in ('present', 'late', 'excused')),
    'requires_checkout', q.require_checkout,
    'pending_checkout', (select checkout_code from public.hasa_quiz_sessions s where s.quiz_id = q.id and s.user_id = auth.uid()
                           and s.checkout_code is not null and s.checked_out_at is null order by s.submitted_at desc limit 1)
  ) order by q.created_at), '[]'::jsonb)
  from public.hasa_quizzes q
  where q.course_id = p_course and q.published and public.hasa_is_member_of(p_course);
$$;

-- Grants ---------------------------------------------------------------------------------------------------------
do $$ declare f text; begin
  foreach f in array array['hasa_review_written_pending(int)', 'hasa_review_written_suggest(uuid, uuid, numeric, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, hasa_reviewer', f);   -- authenticated: admins (checked inside)
  end loop;
  foreach f in array array['hasa_written_queue(uuid, uuid, boolean)', 'hasa_written_confirm(uuid, numeric, text)',
                           'hasa_quiz_start(uuid)', 'hasa_quiz_answer(uuid, int, text)', 'hasa_quiz_results(uuid)', 'hasa_quiz_student_list(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['hasa_quiz_finalize(uuid, text)', 'hasa_written_recount(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;
