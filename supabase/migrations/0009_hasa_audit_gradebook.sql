-- 0009 Hasa: extend the change log (0008) to the gradebook (0007), which was built in parallel and came after it.
-- Target: Supabase project ryanmyywhrcdgdbdzwup (shared with Chainage production). Chainage tables are not touched.
-- 1. hasa_grades: every manual mark added, changed or removed is logged (student, component, from -> to, note).
-- 2. hasa_quizzes.component_id (which grade component a quiz counts toward) is added to the quiz settings that are logged.
-- 3. Same table hygiene as 0008: no TRUNCATE/REFERENCES/TRIGGER for signed-in users on hasa_grades.
-- Rollback: drop trigger hasa_audit_grades on public.hasa_grades; drop function public.hasa_audit_grades();
--           re-create hasa_audit_quizzes from 0008; grant truncate, references, trigger on public.hasa_grades to authenticated.

create or replace function public.hasa_component_name(p_course uuid, p_component text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select (t->>'name') || ' · ' || (c->>'name')
       from public.hasa_courses co, jsonb_array_elements(co.grading->'terms') t, jsonb_array_elements(t->'components') c
      where co.id = p_course and c->>'id' = p_component limit 1),
    p_component);
$$;

create or replace function public.hasa_audit_grades() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.hasa_audit_write(new.course_id, 'grade', new.user_id, 'grade_entered',
      jsonb_build_object('student', public.hasa_person(new.user_id), 'component', public.hasa_component_name(new.course_id, new.component_id),
                         'component_id', new.component_id, 'to', new.score, 'note', new.note));
  elsif tg_op = 'UPDATE' then
    if new.score is distinct from old.score or new.note is distinct from old.note or new.component_id is distinct from old.component_id then
      perform public.hasa_audit_write(new.course_id, 'grade', new.user_id, 'grade_changed',
        jsonb_build_object('student', public.hasa_person(new.user_id), 'component', public.hasa_component_name(new.course_id, new.component_id),
                           'component_id', new.component_id, 'from', old.score, 'to', new.score,
                           'note', new.note, 'old_note', case when new.note is distinct from old.note then old.note end));
    end if;
  else
    perform public.hasa_audit_write(old.course_id, 'grade', old.user_id, 'grade_removed',
      jsonb_build_object('student', public.hasa_person(old.user_id), 'component', public.hasa_component_name(old.course_id, old.component_id),
                         'component_id', old.component_id, 'from', old.score, 'note', old.note));
  end if;
  return null;
end $$;
drop trigger if exists hasa_audit_grades on public.hasa_grades;
create trigger hasa_audit_grades after insert or update or delete on public.hasa_grades for each row execute function public.hasa_audit_grades();

create or replace function public.hasa_audit_quizzes() returns trigger language plpgsql security definer set search_path = public as $$
declare d jsonb := '{}'::jsonb; k text;
begin
  if tg_op = 'INSERT' then
    perform public.hasa_audit_write(new.course_id, 'quiz', new.id, 'quiz_created',
      jsonb_build_object('title', new.title, 'published', new.published, 'counts_toward', public.hasa_component_name(new.course_id, new.component_id)));
    return null;
  elsif tg_op = 'DELETE' then
    perform public.hasa_audit_write(old.course_id, 'quiz', old.id, 'quiz_deleted', jsonb_build_object('title', old.title));
    return null;
  end if;
  foreach k in array array['title', 'published', 'item_count', 'item_seconds', 'time_limit_minutes', 'max_attempts', 'max_leaves',
                           'trap_enabled', 'review_released', 'opens_at', 'closes_at', 'start_lesson_id', 'end_lesson_id', 'term',
                           'component_id'] loop
    if (to_jsonb(new)->k) is distinct from (to_jsonb(old)->k) then
      d := d || jsonb_build_object(k, jsonb_build_object('from', to_jsonb(old)->k, 'to', to_jsonb(new)->k));
    end if;
  end loop;
  if d <> '{}'::jsonb then
    perform public.hasa_audit_write(new.course_id, 'quiz', new.id, 'quiz_changed', jsonb_build_object('title', new.title, 'changes', d));
  end if;
  return null;
end $$;

revoke truncate, references, trigger on public.hasa_grades from authenticated;
revoke all on function public.hasa_audit_grades() from public, anon, authenticated;
revoke all on function public.hasa_component_name(uuid, text) from public, anon, authenticated;
revoke all on function public.hasa_audit_quizzes() from public, anon, authenticated;
