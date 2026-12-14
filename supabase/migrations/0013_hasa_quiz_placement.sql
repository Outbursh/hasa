-- 0013 Hasa: place each quiz in the week list, like a lesson. Earl, 2026-12-14: "the quiz shows on every lesson, it should be
-- shown as last lesson on the specific week where the teacher can also arrange where it is placed".
--
-- 1. hasa_quizzes.week_id: the week whose list shows the quiz. Filled automatically with the week of the quiz's last lesson
--    (the later of start/end in course order) when it is empty, and again when the lesson range changes without the week
--    being chosen in the same update. A deleted week sets it empty → back to the automatic week.
-- 2. hasa_quizzes.position: where it sits among that week's lessons (same numbers as hasa_lessons.position; a lesson with the
--    same number comes first). Empty = after all the week's lessons, so a quiz stays last when lessons are added later.
--    The app writes it when the teacher moves the quiz with ↑/↓ and empties it again when the quiz is moved to the end.
-- Students already read published quizzes through the hasa_quizzes_student policy; no new function is exposed.
-- Additive only (no drop, no row changes). Neither column is in the audit trigger's list, so moving a quiz isn't logged as a settings change.
-- Undo:
--   drop trigger if exists hasa_quizzes_place on public.hasa_quizzes; drop function if exists public.hasa_quiz_place();
--   drop function if exists public.hasa_quiz_default_week(uuid, uuid);
--   alter table public.hasa_quizzes drop column if exists position, drop column if exists week_id;

alter table public.hasa_quizzes add column if not exists week_id uuid references public.hasa_weeks(id) on delete set null;
alter table public.hasa_quizzes add column if not exists position int check (position is null or position between 0 and 10000);
create index if not exists hasa_quizzes_week_idx on public.hasa_quizzes(week_id);

-- the week of whichever of the two lessons comes later in course order (week number, then position)
create or replace function public.hasa_quiz_default_week(p_start uuid, p_end uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select l.week_id from public.hasa_lessons l join public.hasa_weeks w on w.id = l.week_id
   where l.id in (p_start, p_end)
   order by w.number desc, l.position desc, l.created_at desc
   limit 1;
$$;
revoke all on function public.hasa_quiz_default_week(uuid, uuid) from public, anon, authenticated;

create or replace function public.hasa_quiz_place() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.week_id is not distinct from old.week_id
     and (new.start_lesson_id is distinct from old.start_lesson_id or new.end_lesson_id is distinct from old.end_lesson_id) then
    new.week_id := null;   -- range moved and no week chosen: follow the range again
    new.position := null;
  end if;
  if new.week_id is null then
    new.week_id := public.hasa_quiz_default_week(new.start_lesson_id, new.end_lesson_id);
    new.position := null;
  elsif not exists (select 1 from public.hasa_weeks where id = new.week_id and course_id = new.course_id) then
    raise exception 'week_not_in_course';
  end if;
  return new;
end $$;
revoke all on function public.hasa_quiz_place() from public, anon, authenticated;
create or replace trigger hasa_quizzes_place before insert or update of week_id, start_lesson_id, end_lesson_id on public.hasa_quizzes
  for each row execute function public.hasa_quiz_place();

-- Existing quizzes keep week_id empty until their next save; the app treats an empty week as "the week of the last lesson,
-- last in it" (lib/weekItems.ts quizWeek), the same rule as the trigger. No row is rewritten here.
