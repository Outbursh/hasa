-- 0008 Hasa (applied 2026-12-13 as migration `hasa_0006_hardening_audit`, version 20261212164738; renumbered in the repo because 0006/0007 were taken by parallel work): hardening + change log (Earl's go 2026-12-13 to prepare and test).
-- Target: Supabase project ryanmyywhrcdgdbdzwup (shared with Chainage production). Chainage tables/functions are not touched.
--
-- 1. Hasa admins are made only inside Hasa: hasa_ensure_profile no longer copies Chainage's admin role (profiles.role).
--    Existing Hasa profiles are unchanged (Earl stays admin).
-- 2. Change log hasa_audit_log: who did what and when for role changes, teacher-request decisions, enrollment decisions,
--    course settings (grading scheme, joining, code, archive), quizzes, make-up grants, answer-key edits, co-teachers,
--    and attempts closed by someone other than the student. Written only by triggers; nobody can edit or delete entries
--    through the app. Admin reads everything; a course's teachers read that course's entries.
-- 3. Older advisor items: hasa_touch gets a fixed search_path; signed-out visitors (anon) lose table permissions on Hasa
--    tables and EXECUTE on Hasa helpers (they already got nothing because of RLS / auth checks). Kept for anon on purpose:
--    hasa_vault_capture_info (capture link check before sign-in). Trigger-only functions lose API EXECUTE entirely.
-- 4. Bug found by the dry run (from 0001): a non-admin teacher couldn't create a course. The app inserts and reads the row back
--    (insert ... returning); the read check hasa_is_member_of(id) looks the course up by id, and the new row isn't visible to
--    that lookup yet, so RLS rejected it. Fix: the read policy also accepts owner_id = auth.uid() from the row itself.
--
-- Rollback:
--   recreate hasa_courses_select as: using (public.hasa_is_member_of(id));
--   create or replace hasa_ensure_profile from 0001 (restores the Chainage-admin copy);
--   drop trigger hasa_audit_* on each table; drop function public.hasa_audit_*; drop table public.hasa_audit_log;
--   alter function public.hasa_touch() reset search_path;
--   grant all on the 0001 hasa tables to anon; grant execute on the listed functions to anon (and authenticated for triggers).

-- 1 ----------------------------------------------------------------------------------------------------------------
create or replace function public.hasa_ensure_profile() returns public.hasa_profiles
language plpgsql security definer set search_path = public as $$
declare u auth.users; p public.hasa_profiles;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into p from public.hasa_profiles where id = auth.uid();
  if found then return p; end if;
  select * into u from auth.users where id = auth.uid();
  insert into public.hasa_profiles (id, email, first_name, last_name, full_name, platform_role)
  values (u.id, u.email,
          coalesce(u.raw_user_meta_data->>'first_name', (select first_name from public.profiles where id = u.id)),
          coalesce(u.raw_user_meta_data->>'last_name', (select last_name from public.profiles where id = u.id)),
          coalesce(u.raw_user_meta_data->>'full_name', (select full_name from public.profiles where id = u.id)),
          'student')
  returning * into p;
  return p;
end $$;

-- 2 ----------------------------------------------------------------------------------------------------------------
create table if not exists public.hasa_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,                -- auth.uid() of whoever made the change; null = direct database change (no signed-in user)
  actor_name text,
  course_id uuid,            -- no FK on purpose: entries outlive deleted courses and users
  entity text not null,
  entity_id uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb
);
alter table public.hasa_audit_log enable row level security;
create index if not exists hasa_audit_course_idx on public.hasa_audit_log(course_id, at desc);
create index if not exists hasa_audit_at_idx on public.hasa_audit_log(at desc);
drop policy if exists hasa_audit_read on public.hasa_audit_log;
create policy hasa_audit_read on public.hasa_audit_log for select to authenticated
  using (public.hasa_is_admin() or (course_id is not null and public.hasa_is_teacher_of(course_id)));
revoke all on public.hasa_audit_log from anon, authenticated;
grant select on public.hasa_audit_log to authenticated;

create or replace function public.hasa_audit_write(p_course uuid, p_entity text, p_id uuid, p_action text, p_detail jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.hasa_audit_log (actor, actor_name, course_id, entity, entity_id, action, detail)
  values (auth.uid(),
          (select coalesce(full_name, email) from public.hasa_profiles where id = auth.uid()),
          p_course, p_entity, p_id, p_action, coalesce(p_detail, '{}'::jsonb));
end $$;

create or replace function public.hasa_person(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(full_name, email) from public.hasa_profiles where id = p;
$$;

-- profiles: role changes
create or replace function public.hasa_audit_profiles() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.platform_role is distinct from old.platform_role then
    perform public.hasa_audit_write(null, 'profile', new.id, 'role_changed',
      jsonb_build_object('user', public.hasa_person(new.id), 'from', old.platform_role, 'to', new.platform_role));
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_profiles on public.hasa_profiles;
create trigger hasa_audit_profiles after update on public.hasa_profiles for each row execute function public.hasa_audit_profiles();

-- teacher requests: decisions
create or replace function public.hasa_audit_teacher_requests() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    perform public.hasa_audit_write(null, 'teacher_request', new.user_id, 'teacher_request_' || new.status,
      jsonb_build_object('user', public.hasa_person(new.user_id), 'school', new.school, 'from', old.status));
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_teacher_requests on public.hasa_teacher_requests;
create trigger hasa_audit_teacher_requests after update on public.hasa_teacher_requests for each row execute function public.hasa_audit_teacher_requests();

-- enrollments: requests, decisions, section moves, removals
create or replace function public.hasa_audit_enrollments() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.hasa_audit_write(new.course_id, 'enrollment', new.user_id, case when new.status = 'pending' then 'join_requested' else 'joined' end,
      jsonb_build_object('student', public.hasa_person(new.user_id), 'status', new.status,
                         'section', (select name from public.hasa_sections where id = new.section_id)));
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      perform public.hasa_audit_write(new.course_id, 'enrollment', new.user_id,
        case when old.status in ('pending', 'declined', 'dropped') and new.status = 'pending' then 'join_requested'
             when old.status = 'pending' and new.status = 'active' then 'join_accepted'
             when new.status = 'declined' then 'join_declined'
             when new.status = 'dropped' then 'student_dropped'
             when new.status = 'active' then 'student_restored'
             else 'enrollment_status' end,
        jsonb_build_object('student', public.hasa_person(new.user_id), 'from', old.status, 'to', new.status));
    end if;
    if new.section_id is distinct from old.section_id then
      perform public.hasa_audit_write(new.course_id, 'enrollment', new.user_id, 'section_changed',
        jsonb_build_object('student', public.hasa_person(new.user_id),
                           'from', (select name from public.hasa_sections where id = old.section_id),
                           'to', (select name from public.hasa_sections where id = new.section_id)));
    end if;
  else
    perform public.hasa_audit_write(old.course_id, 'enrollment', old.user_id, 'enrollment_removed',
      jsonb_build_object('student', public.hasa_person(old.user_id), 'status', old.status));
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_enrollments on public.hasa_enrollments;
create trigger hasa_audit_enrollments after insert or update or delete on public.hasa_enrollments for each row execute function public.hasa_audit_enrollments();

-- courses: settings that affect grades or who gets in
create or replace function public.hasa_audit_courses() returns trigger language plpgsql security definer set search_path = public as $$
declare d jsonb := '{}'::jsonb;
begin
  if tg_op = 'DELETE' then
    perform public.hasa_audit_write(old.id, 'course', old.id, 'course_deleted', jsonb_build_object('code', old.code, 'title', old.title));
    return null;
  end if;
  if new.grading is distinct from old.grading then d := d || jsonb_build_object('grading', jsonb_build_object('from', old.grading, 'to', new.grading)); end if;
  if new.join_approval is distinct from old.join_approval then d := d || jsonb_build_object('join_approval', jsonb_build_object('from', old.join_approval, 'to', new.join_approval)); end if;
  if new.join_open is distinct from old.join_open then d := d || jsonb_build_object('join_open', jsonb_build_object('from', old.join_open, 'to', new.join_open)); end if;
  if new.join_code is distinct from old.join_code then d := d || jsonb_build_object('join_code', jsonb_build_object('from', old.join_code, 'to', new.join_code)); end if;
  if new.archived is distinct from old.archived then d := d || jsonb_build_object('archived', jsonb_build_object('from', old.archived, 'to', new.archived)); end if;
  if d <> '{}'::jsonb then
    perform public.hasa_audit_write(new.id, 'course', new.id,
      case when d ? 'grading' and (select count(*) from jsonb_object_keys(d)) = 1 then 'grading_changed' else 'course_settings_changed' end, d);
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_courses on public.hasa_courses;
create trigger hasa_audit_courses after update or delete on public.hasa_courses for each row execute function public.hasa_audit_courses();

-- co-teachers
create or replace function public.hasa_audit_staff() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.hasa_audit_write(new.course_id, 'course_staff', new.user_id, 'co_teacher_added', jsonb_build_object('teacher', public.hasa_person(new.user_id)));
  else
    perform public.hasa_audit_write(old.course_id, 'course_staff', old.user_id, 'co_teacher_removed', jsonb_build_object('teacher', public.hasa_person(old.user_id)));
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_staff on public.hasa_course_staff;
create trigger hasa_audit_staff after insert or delete on public.hasa_course_staff for each row execute function public.hasa_audit_staff();

-- quizzes: creation, settings that change how students are graded, deletion
create or replace function public.hasa_audit_quizzes() returns trigger language plpgsql security definer set search_path = public as $$
declare d jsonb := '{}'::jsonb; k text;
begin
  if tg_op = 'INSERT' then
    perform public.hasa_audit_write(new.course_id, 'quiz', new.id, 'quiz_created', jsonb_build_object('title', new.title, 'published', new.published));
    return null;
  elsif tg_op = 'DELETE' then
    perform public.hasa_audit_write(old.course_id, 'quiz', old.id, 'quiz_deleted', jsonb_build_object('title', old.title));
    return null;
  end if;
  foreach k in array array['title', 'published', 'item_count', 'item_seconds', 'time_limit_minutes', 'max_attempts', 'max_leaves',
                           'trap_enabled', 'review_released', 'opens_at', 'closes_at', 'start_lesson_id', 'end_lesson_id', 'term'] loop
    if (to_jsonb(new)->k) is distinct from (to_jsonb(old)->k) then
      d := d || jsonb_build_object(k, jsonb_build_object('from', to_jsonb(old)->k, 'to', to_jsonb(new)->k));
    end if;
  end loop;
  if d <> '{}'::jsonb then
    perform public.hasa_audit_write(new.course_id, 'quiz', new.id, 'quiz_changed', jsonb_build_object('title', new.title, 'changes', d));
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_quizzes on public.hasa_quizzes;
create trigger hasa_audit_quizzes after insert or update or delete on public.hasa_quizzes for each row execute function public.hasa_audit_quizzes();

-- make-up grants
create or replace function public.hasa_audit_grants() returns trigger language plpgsql security definer set search_path = public as $$
declare r record; v_course uuid; v_title text;
begin
  if tg_op = 'INSERT' then r := new; else r := old; end if;
  select course_id, title into v_course, v_title from public.hasa_quizzes where id = r.quiz_id;
  perform public.hasa_audit_write(v_course, 'quiz_grant', r.id, case when tg_op = 'INSERT' then 'makeup_granted' else 'makeup_removed' end,
    jsonb_build_object('quiz', v_title, 'student', public.hasa_person(r.user_id), 'extra_attempts', r.extra_attempts,
                       'expires_at', r.expires_at, 'note', r.note));
  return null;
end $$;
drop trigger if exists hasa_audit_grants on public.hasa_quiz_grants;
create trigger hasa_audit_grants after insert or delete on public.hasa_quiz_grants for each row execute function public.hasa_audit_grants();

-- answer key / points edits (affect attempts submitted afterwards)
create or replace function public.hasa_audit_questions() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform public.hasa_audit_write(old.course_id, 'question', old.id, 'question_deleted', jsonb_build_object('prompt', left(old.prompt, 120)));
  elsif new.correct is distinct from old.correct or new.points is distinct from old.points or new.active is distinct from old.active then
    perform public.hasa_audit_write(new.course_id, 'question', new.id, 'question_changed',
      jsonb_build_object('prompt', left(new.prompt, 120),
        'correct', case when new.correct is distinct from old.correct then jsonb_build_object('from', old.correct, 'to', new.correct) end,
        'points', case when new.points is distinct from old.points then jsonb_build_object('from', old.points, 'to', new.points) end,
        'active', case when new.active is distinct from old.active then jsonb_build_object('from', old.active, 'to', new.active) end));
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_questions on public.hasa_questions;
create trigger hasa_audit_questions after update or delete on public.hasa_questions for each row execute function public.hasa_audit_questions();

-- attempts: closed by someone other than the student, or score changed after submission
create or replace function public.hasa_audit_sessions() returns trigger language plpgsql security definer set search_path = public as $$
declare v_course uuid; v_title text;
begin
  select course_id, title into v_course, v_title from public.hasa_quizzes where id = new.quiz_id;
  if old.submitted_at is null and new.submitted_at is not null and auth.uid() is distinct from new.user_id then
    perform public.hasa_audit_write(v_course, 'quiz_session', new.id, 'attempt_closed',
      jsonb_build_object('quiz', v_title, 'student', public.hasa_person(new.user_id), 'attempt', new.attempt_no,
                         'reason', new.finalized_by, 'score', new.score, 'total', new.total));
  elsif old.submitted_at is not null and (new.score is distinct from old.score or new.total is distinct from old.total) then
    perform public.hasa_audit_write(v_course, 'quiz_session', new.id, 'score_changed',
      jsonb_build_object('quiz', v_title, 'student', public.hasa_person(new.user_id), 'attempt', new.attempt_no,
                         'from', old.score, 'to', new.score, 'total', new.total));
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_sessions on public.hasa_quiz_sessions;
create trigger hasa_audit_sessions after update on public.hasa_quiz_sessions for each row execute function public.hasa_audit_sessions();

-- 3 ----------------------------------------------------------------------------------------------------------------
alter function public.hasa_touch() set search_path = public;

revoke all on public.hasa_profiles, public.hasa_courses, public.hasa_course_staff, public.hasa_sections, public.hasa_enrollments,
              public.hasa_weeks, public.hasa_lessons, public.hasa_teacher_requests from anon;
revoke truncate, references, trigger on public.hasa_profiles, public.hasa_courses, public.hasa_course_staff, public.hasa_sections,
              public.hasa_enrollments, public.hasa_weeks, public.hasa_lessons, public.hasa_teacher_requests,
              public.hasa_questions, public.hasa_quizzes, public.hasa_quiz_sessions, public.hasa_quiz_grants from authenticated;

-- helpers signed-in users need; signed-out visitors don't
do $$ declare f text; begin
  foreach f in array array['hasa_can_teach()', 'hasa_is_admin()', 'hasa_is_member_of(uuid)', 'hasa_is_teacher_of(uuid)',
                           'hasa_ensure_profile()', 'hasa_preview_course(text)', 'hasa_request_teacher(text, text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- trigger-only and internal functions: not callable through the API at all
  foreach f in array array['hasa_touch()', 'hasa_guard_role()', 'hasa_course_defaults()', 'hasa_lesson_course()',
                           'hasa_audit_write(uuid, text, uuid, text, jsonb)', 'hasa_person(uuid)',
                           'hasa_audit_profiles()', 'hasa_audit_teacher_requests()', 'hasa_audit_enrollments()', 'hasa_audit_courses()',
                           'hasa_audit_staff()', 'hasa_audit_quizzes()', 'hasa_audit_grants()', 'hasa_audit_questions()',
                           'hasa_audit_sessions()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;

-- 4 ----------------------------------------------------------------------------------------------------------------
drop policy if exists hasa_courses_select on public.hasa_courses;
create policy hasa_courses_select on public.hasa_courses for select to authenticated
  using (owner_id = auth.uid() or public.hasa_is_member_of(id));
