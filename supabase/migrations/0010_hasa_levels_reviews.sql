-- 0010 Hasa: course levels + daily lesson review (flags, holds, feedback). Plan: PLAN-ai-lessons.md (Earl, 2026-12-13).
-- Target: Supabase project ryanmyywhrcdgdbdzwup (shared with Chainage production). Chainage tables are not touched.
--
-- 1. hasa_courses.level: 'college' (default; every existing course, ME 322L included, stays college) | 'jhs' | 'shs'.
-- 2. Review flags (hasa_reviews) on a lesson or a question, with a feedback thread (hasa_review_messages) and a run log
--    (hasa_review_runs). Flags are written only by the reviewer (the daily review task, through hasa_review_flag) or an admin.
--    Teachers of the course see their flags and reply (hasa_review_reply). Only the reviewer/admin closes a flag
--    (hasa_review_decide: resolved | dismissed). The review never edits lesson or question content.
-- 3. Hold: an open flag with hold = true takes that question out of quiz draws (hasa_quiz_start) until the flag is closed.
--    Earl: flagged answer keys are put on hold.
-- 4. Role hasa_reviewer (NOLOGIN): what the daily review task switches to (set local role hasa_reviewer) so it can only read
--    Hasa content and call the review functions; any other write fails. Granted to postgres so the task can switch.
-- 5. Change log entries for flags, replies and decisions.
--
-- Rollback (reverse order):
--   re-create hasa_quiz_start from 0003 (without "and not public.hasa_question_held(qq.id)");
--   drop function hasa_review_flag, hasa_review_reply, hasa_review_decide, hasa_review_run_start, hasa_review_run_finish,
--     hasa_review_changed_since, hasa_question_held, hasa_is_reviewer, hasa_audit_reviews;
--   drop table hasa_review_messages, hasa_reviews, hasa_review_runs; revoke hasa_reviewer from postgres; drop role hasa_reviewer;
--   alter table hasa_courses drop column level.

-- 1 ----------------------------------------------------------------------------------------------------------------
alter table public.hasa_courses add column if not exists level text not null default 'college';
alter table public.hasa_courses drop constraint if exists hasa_courses_level_check;
alter table public.hasa_courses add constraint hasa_courses_level_check check (level in ('college', 'jhs', 'shs'));

-- 2 ----------------------------------------------------------------------------------------------------------------
create table if not exists public.hasa_review_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  since timestamptz,              -- content changed after this moment was reviewed
  items_checked int not null default 0,
  flags_raised int not null default 0,
  summary text check (summary is null or length(summary) <= 4000)
);
alter table public.hasa_review_runs enable row level security;

create table if not exists public.hasa_reviews (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.hasa_courses(id) on delete cascade,
  lesson_id uuid references public.hasa_lessons(id) on delete cascade,
  question_id uuid references public.hasa_questions(id) on delete cascade,
  run_id uuid references public.hasa_review_runs(id) on delete set null,
  category text not null check (category in ('answer_key', 'accuracy', 'not_taught', 'suitability', 'copying', 'format', 'other')),
  severity text not null default 'warning' check (severity in ('info', 'warning', 'serious')),
  summary text not null check (length(summary) between 1 and 500),
  detail text check (detail is null or length(detail) <= 4000),
  hold boolean not null default false,
  status text not null default 'open' check (status in ('open', 'teacher_replied', 'resolved', 'dismissed')),
  content_updated_at timestamptz,  -- updated_at of the lesson/question when it was reviewed
  created_by uuid,                 -- null = the daily review task
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid,
  check ((lesson_id is not null) <> (question_id is not null)),
  check (not hold or question_id is not null)
);
alter table public.hasa_reviews enable row level security;
create index if not exists hasa_reviews_course_idx on public.hasa_reviews(course_id, status);
create index if not exists hasa_reviews_question_open_idx on public.hasa_reviews(question_id) where hold and status in ('open', 'teacher_replied');
create index if not exists hasa_reviews_lesson_idx on public.hasa_reviews(lesson_id);

create table if not exists public.hasa_review_messages (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.hasa_reviews(id) on delete cascade,
  author uuid,                     -- null = the daily review task
  kind text not null default 'comment' check (kind in ('comment', 'fixed', 'disagree', 'decision')),
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.hasa_review_messages enable row level security;
create index if not exists hasa_review_messages_review_idx on public.hasa_review_messages(review_id, created_at);

-- Reading: admin everything; a course's teachers their course's flags and messages. No direct writes through the API.
drop policy if exists hasa_reviews_read on public.hasa_reviews;
create policy hasa_reviews_read on public.hasa_reviews for select to authenticated
  using (public.hasa_is_admin() or public.hasa_is_teacher_of(course_id));
drop policy if exists hasa_review_messages_read on public.hasa_review_messages;
create policy hasa_review_messages_read on public.hasa_review_messages for select to authenticated
  using (exists (select 1 from public.hasa_reviews r where r.id = review_id and (public.hasa_is_admin() or public.hasa_is_teacher_of(r.course_id))));
drop policy if exists hasa_review_runs_read on public.hasa_review_runs;
create policy hasa_review_runs_read on public.hasa_review_runs for select to authenticated using (public.hasa_is_admin());
revoke all on public.hasa_reviews, public.hasa_review_messages, public.hasa_review_runs from anon, authenticated;
grant select on public.hasa_reviews, public.hasa_review_messages, public.hasa_review_runs to authenticated;

-- 3 ----------------------------------------------------------------------------------------------------------------
create or replace function public.hasa_question_held(p_question uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hasa_reviews r where r.question_id = p_question and r.hold and r.status in ('open', 'teacher_replied'));
$$;

create or replace function public.hasa_quiz_start(p_quiz uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare qz public.hasa_quizzes; s_id uuid; n_attempt int; items jsonb := '[]'::jsonb; q public.hasa_questions;
        ord jsonb; trap jsonb; nchoices int; wrong int[]; perm int[]; available int;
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
  if coalesce(public.hasa_quiz_attempts_left(p_quiz, auth.uid()), 0) <= 0 then raise exception 'no_attempts_left'; end if;
  select count(*) into available from public.hasa_questions qq where qq.active and not public.hasa_question_held(qq.id) and qq.lesson_id in (select lesson_id from public.hasa_quiz_lessons(p_quiz));
  if available = 0 then raise exception 'no_questions'; end if;
  for q in
    select qq.* from public.hasa_questions qq
    where qq.active and not public.hasa_question_held(qq.id) and qq.lesson_id in (select lesson_id from public.hasa_quiz_lessons(p_quiz))
    order by random() limit qz.item_count
  loop
    ord := null; trap := null;
    if q.kind = 'mc' then
      nchoices := jsonb_array_length(q.choices);
      select array_agg(g order by random()) into perm from generate_series(0, nchoices - 1) g;
      ord := to_jsonb(perm);
      if qz.trap_enabled then
        select array_agg(pos - 1) into wrong from unnest(perm) with ordinality as u(orig, pos) where orig <> (q.correct->>'index')::int;
        trap := to_jsonb((wrong[1 + floor(random() * array_length(wrong, 1))::int])::text);
      end if;
    elsif qz.trap_enabled then
      trap := to_jsonb(trim(to_char(round(((q.correct->>'value')::numeric) * (case when random() < 0.5 then 1.25 else 0.8 end), 2), 'FM999999999990.99')));
    end if;
    items := items || jsonb_build_object('q', q.id, 'order', ord, 'trap', trap, 'seconds', coalesce(q.seconds, qz.item_seconds));
  end loop;
  select coalesce(max(attempt_no), 0) + 1 into n_attempt from public.hasa_quiz_sessions where quiz_id = p_quiz and user_id = auth.uid();
  insert into public.hasa_quiz_sessions (quiz_id, user_id, attempt_no, items, deadline, item_started_at)
  values (p_quiz, auth.uid(), n_attempt, items,
          case when qz.time_limit_minutes is null then null else now() + make_interval(mins => qz.time_limit_minutes) end, now())
  returning id into s_id;
  return s_id;
end $$;

-- Review functions ----------------------------------------------------------------------------------------------
-- Who may act as reviewer: the hasa_reviewer role (daily task) or a Hasa admin.
create or replace function public.hasa_is_reviewer() returns boolean
language sql stable security definer set search_path = public as $$
  -- Inside SECURITY DEFINER functions current_user is the owner, so read the role the caller switched to (SET ROLE sets the
  -- 'role' setting; PostgREST sets it to 'authenticated' or 'anon', and API users can't change it).
  select coalesce(current_setting('role', true), '') = 'hasa_reviewer' or public.hasa_is_admin();
$$;

create or replace function public.hasa_review_run_start(p_since timestamptz) returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.hasa_is_reviewer() then raise exception 'not_allowed'; end if;
  insert into public.hasa_review_runs (since) values (p_since) returning id into v;
  return v;
end $$;

create or replace function public.hasa_review_run_finish(p_run uuid, p_items int, p_summary text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.hasa_is_reviewer() then raise exception 'not_allowed'; end if;
  update public.hasa_review_runs
     set finished_at = now(), items_checked = greatest(coalesce(p_items, 0), 0),
         flags_raised = (select count(*) from public.hasa_reviews where run_id = p_run), summary = left(p_summary, 4000)
   where id = p_run and finished_at is null;
end $$;

-- What to review: lessons and questions created or changed after p_since (default: the last finished run's start).
create or replace function public.hasa_review_changed_since(p_since timestamptz default null)
returns table (kind text, id uuid, course_id uuid, course_code text, course_level text, lesson_id uuid, lesson_title text,
               updated_at timestamptz, published boolean, active boolean, content jsonb)
language sql stable security definer set search_path = public as $$
  with s as (
    select coalesce(p_since, (select max(started_at) from public.hasa_review_runs where finished_at is not null), '-infinity'::timestamptz) as t
  )
  select 'lesson', l.id, l.course_id, c.code, c.level, l.id, l.title, l.updated_at, l.published, null::boolean,
         jsonb_build_object('title', l.title, 'blocks', l.blocks)
    from public.hasa_lessons l join public.hasa_courses c on c.id = l.course_id, s
   where public.hasa_is_reviewer() and not c.archived and l.updated_at > s.t
  union all
  select 'question', q.id, q.course_id, c.code, c.level, q.lesson_id, l.title, q.updated_at, null::boolean, q.active,
         jsonb_build_object('kind', q.kind, 'prompt', q.prompt, 'choices', q.choices, 'correct', q.correct, 'explanation', q.explanation,
                            'lesson_blocks', l.blocks)
    from public.hasa_questions q join public.hasa_courses c on c.id = q.course_id left join public.hasa_lessons l on l.id = q.lesson_id, s
   where public.hasa_is_reviewer() and not c.archived and q.updated_at > s.t
   order by 3, 1, 8;
$$;

create or replace function public.hasa_review_flag(p_run uuid, p_kind text, p_id uuid, p_category text, p_severity text,
                                                   p_summary text, p_detail text, p_hold boolean)
returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid; v_course uuid; v_updated timestamptz;
begin
  if not public.hasa_is_reviewer() then raise exception 'not_allowed'; end if;
  if p_kind = 'lesson' then
    select course_id, updated_at into v_course, v_updated from public.hasa_lessons where id = p_id;
  elsif p_kind = 'question' then
    select course_id, updated_at into v_course, v_updated from public.hasa_questions where id = p_id;
  else raise exception 'invalid_kind'; end if;
  if v_course is null then raise exception 'not_found'; end if;
  -- one open flag per item and category: add to it instead of piling up duplicates
  select id into v from public.hasa_reviews
   where (lesson_id = p_id or question_id = p_id) and category = p_category and status in ('open', 'teacher_replied') limit 1;
  if v is not null then
    insert into public.hasa_review_messages (review_id, author, kind, body) values (v, auth.uid(), 'comment', left(coalesce(p_detail, p_summary), 2000));
    update public.hasa_reviews set hold = hold or (coalesce(p_hold, false) and question_id is not null), status = 'open',
           content_updated_at = v_updated, updated_at = now() where id = v;
    return v;
  end if;
  insert into public.hasa_reviews (course_id, lesson_id, question_id, run_id, category, severity, summary, detail, hold, content_updated_at, created_by)
  values (v_course, case when p_kind = 'lesson' then p_id end, case when p_kind = 'question' then p_id end, p_run,
          p_category, coalesce(p_severity, 'warning'), left(p_summary, 500), left(p_detail, 4000),
          coalesce(p_hold, false) and p_kind = 'question', v_updated, auth.uid())
  returning id into v;
  return v;
end $$;

-- Teacher (or admin) replies. 'fixed' / 'disagree' move the flag to teacher_replied; it stays held until the reviewer decides.
create or replace function public.hasa_review_reply(p_review uuid, p_kind text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.hasa_reviews;
begin
  select * into r from public.hasa_reviews where id = p_review;
  if not found or not (public.hasa_is_teacher_of(r.course_id) or public.hasa_is_admin()) then raise exception 'not_allowed'; end if;
  if r.status in ('resolved', 'dismissed') then raise exception 'review_closed'; end if;
  if p_kind not in ('comment', 'fixed', 'disagree') then raise exception 'invalid_kind'; end if;
  if coalesce(length(trim(p_body)), 0) = 0 then raise exception 'empty_message'; end if;
  insert into public.hasa_review_messages (review_id, author, kind, body) values (p_review, auth.uid(), p_kind, left(trim(p_body), 2000));
  update public.hasa_reviews
     set status = case when p_kind in ('fixed', 'disagree') and not public.hasa_is_reviewer() then 'teacher_replied' else status end,
         updated_at = now()
   where id = p_review;
end $$;

-- Reviewer/admin closes a flag (lifts the hold) or reopens it.
create or replace function public.hasa_review_decide(p_review uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.hasa_is_reviewer() then raise exception 'not_allowed'; end if;
  if p_status not in ('resolved', 'dismissed', 'open') then raise exception 'invalid_status'; end if;
  update public.hasa_reviews
     set status = p_status, updated_at = now(),
         decided_at = case when p_status = 'open' then null else now() end,
         decided_by = case when p_status = 'open' then null else auth.uid() end
   where id = p_review;
  if not found then raise exception 'not_found'; end if;
  if coalesce(length(trim(p_note)), 0) > 0 then
    insert into public.hasa_review_messages (review_id, author, kind, body) values (p_review, auth.uid(), 'decision', left(trim(p_note), 2000));
  end if;
end $$;

-- 5 ----------------------------------------------------------------------------------------------------------------
create or replace function public.hasa_audit_reviews() returns trigger language plpgsql security definer set search_path = public as $$
declare v_what text;
begin
  v_what := coalesce((select title from public.hasa_lessons where id = coalesce(new.lesson_id, old.lesson_id)),
                     (select left(prompt, 120) from public.hasa_questions where id = coalesce(new.question_id, old.question_id)));
  if tg_op = 'INSERT' then
    perform public.hasa_audit_write(new.course_id, 'review', new.id, 'review_flagged',
      jsonb_build_object('item', v_what, 'category', new.category, 'severity', new.severity, 'summary', new.summary, 'hold', new.hold));
  elsif new.status is distinct from old.status or new.hold is distinct from old.hold then
    perform public.hasa_audit_write(new.course_id, 'review', new.id,
      case when new.status in ('resolved', 'dismissed') then 'review_' || new.status
           when new.status = 'teacher_replied' then 'review_teacher_replied'
           when new.hold and not old.hold then 'review_hold_added' else 'review_reopened' end,
      jsonb_build_object('item', v_what, 'from', old.status, 'to', new.status, 'hold', new.hold));
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_reviews on public.hasa_reviews;
create trigger hasa_audit_reviews after insert or update on public.hasa_reviews for each row execute function public.hasa_audit_reviews();

drop trigger if exists hasa_reviews_touch on public.hasa_reviews;
create trigger hasa_reviews_touch before update on public.hasa_reviews for each row execute function public.hasa_touch();

-- 4 ----------------------------------------------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'hasa_reviewer') then
    create role hasa_reviewer nologin;
  end if;
end $$;
grant hasa_reviewer to postgres;
grant usage on schema public to hasa_reviewer;
grant select on public.hasa_courses, public.hasa_weeks, public.hasa_lessons, public.hasa_questions,
                public.hasa_reviews, public.hasa_review_messages, public.hasa_review_runs to hasa_reviewer;
drop policy if exists hasa_courses_reviewer on public.hasa_courses;
create policy hasa_courses_reviewer on public.hasa_courses for select to hasa_reviewer using (true);
drop policy if exists hasa_weeks_reviewer on public.hasa_weeks;
create policy hasa_weeks_reviewer on public.hasa_weeks for select to hasa_reviewer using (true);
drop policy if exists hasa_lessons_reviewer on public.hasa_lessons;
create policy hasa_lessons_reviewer on public.hasa_lessons for select to hasa_reviewer using (true);
drop policy if exists hasa_questions_reviewer on public.hasa_questions;
create policy hasa_questions_reviewer on public.hasa_questions for select to hasa_reviewer using (true);
drop policy if exists hasa_reviews_reviewer on public.hasa_reviews;
create policy hasa_reviews_reviewer on public.hasa_reviews for select to hasa_reviewer using (true);
drop policy if exists hasa_review_messages_reviewer on public.hasa_review_messages;
create policy hasa_review_messages_reviewer on public.hasa_review_messages for select to hasa_reviewer using (true);
drop policy if exists hasa_review_runs_reviewer on public.hasa_review_runs;
create policy hasa_review_runs_reviewer on public.hasa_review_runs for select to hasa_reviewer using (true);

-- Function grants ------------------------------------------------------------------------------------------------
do $$ declare f text; begin
  foreach f in array array['hasa_review_run_start(timestamptz)', 'hasa_review_run_finish(uuid, int, text)', 'hasa_review_changed_since(timestamptz)',
                           'hasa_review_flag(uuid, text, uuid, text, text, text, text, boolean)', 'hasa_review_decide(uuid, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, hasa_reviewer', f);   -- authenticated: admins (checked inside)
  end loop;
  execute 'revoke all on function public.hasa_review_reply(uuid, text, text) from public, anon';
  execute 'grant execute on function public.hasa_review_reply(uuid, text, text) to authenticated';
  foreach f in array array['hasa_question_held(uuid)', 'hasa_is_reviewer()', 'hasa_audit_reviews()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
  -- helpers the reviewer's functions and RLS need when running as hasa_reviewer
  execute 'grant execute on function public.hasa_is_reviewer() to hasa_reviewer';
  execute 'grant execute on function public.hasa_is_admin() to hasa_reviewer';
end $$;
