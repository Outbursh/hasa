-- 0012 Hasa: practice questions at the end of each lesson, and links to the quizzes that cover a lesson.
-- Earl, 2026-12-14: "the quizzes should be accessible at the bottom of each lesson" → both an ungraded practice check
-- from the lesson's own questions and a link to any graded quiz whose lesson range includes the lesson.
--
-- 1. hasa_questions.practice (default false): show the question at the end of its lesson as an ungraded practice item.
--    Practice items and their answers are visible to students, so a question that is BOTH practice and active can be
--    learned before a graded quiz. The Question bank warns about that; the teacher decides.
-- 2. hasa_can_read_lesson(lesson): the same rule as the hasa_lessons select policy (teacher of the course, or an active
--    member when the lesson and its week are published).
-- 3. hasa_lesson_practice(lesson): the lesson's practice questions WITHOUT answer keys. Held questions (open review flag
--    with hold) are left out.
-- 4. hasa_practice_check(question, answer): grades one try with the quiz rule (hasa_quiz_grade_item) and returns the key and
--    explanation. Nothing is stored and it never touches quiz sessions or grades.
-- 5. hasa_lesson_quizzes(lesson): ids of the course's published quizzes whose range (hasa_quiz_lessons) includes the lesson.
--    The page joins these with hasa_quiz_student_list for status, so this file does not redefine that function (0011 does).
--
-- Independent of 0011 (Stage C): touches no function 0011 redefines. Practice ignores number variants (uses the base question).
-- Undo:
--   drop function if exists public.hasa_lesson_quizzes(uuid), public.hasa_practice_check(uuid, text),
--     public.hasa_lesson_practice(uuid), public.hasa_can_read_lesson(uuid);
--   alter table public.hasa_questions drop column if exists practice;

-- 1 ----------------------------------------------------------------------------------------------------------------
alter table public.hasa_questions add column if not exists practice boolean not null default false;
create index if not exists hasa_questions_practice_idx on public.hasa_questions(lesson_id) where practice;

-- 2 ----------------------------------------------------------------------------------------------------------------
create or replace function public.hasa_can_read_lesson(p_lesson uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.hasa_lessons l join public.hasa_weeks w on w.id = l.week_id
     where l.id = p_lesson
       and (public.hasa_is_teacher_of(l.course_id)
            or (l.published and w.published and public.hasa_is_member_of(l.course_id))));
$$;

-- 3 ----------------------------------------------------------------------------------------------------------------
create or replace function public.hasa_lesson_practice(p_lesson uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', q.id, 'kind', q.kind, 'prompt', q.prompt,
           'choices', case when q.kind = 'mc' then q.choices else '[]'::jsonb end,
           'unit', q.correct->>'unit')
         order by q.created_at, q.id), '[]'::jsonb)
    from public.hasa_questions q
   where q.lesson_id = p_lesson and q.practice
     and not public.hasa_question_held(q.id)
     and public.hasa_can_read_lesson(p_lesson);
$$;

-- 4 ----------------------------------------------------------------------------------------------------------------
create or replace function public.hasa_practice_check(p_question uuid, p_answer text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q public.hasa_questions;
begin
  select * into q from public.hasa_questions where id = p_question and practice and lesson_id is not null;
  if q.id is null or not public.hasa_can_read_lesson(q.lesson_id) or public.hasa_question_held(q.id) then
    raise exception 'practice_not_available' using errcode = '42501';
  end if;
  if p_answer is null or length(p_answer) > 100 then raise exception 'bad_answer' using errcode = '22023'; end if;
  return jsonb_build_object(
    'correct', public.hasa_quiz_grade_item(q, p_answer),
    'key', case when q.kind = 'mc' then q.correct->'index'
                else jsonb_build_object('value', q.correct->'value', 'unit', q.correct->>'unit') end,
    'explanation', q.explanation);
end $$;

-- 5 ----------------------------------------------------------------------------------------------------------------
create or replace function public.hasa_lesson_quizzes(p_lesson uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(z.id order by z.created_at), '[]'::jsonb)
    from public.hasa_quizzes z
   where z.published
     and z.course_id = (select course_id from public.hasa_lessons where id = p_lesson)
     and public.hasa_can_read_lesson(p_lesson)
     and exists (select 1 from public.hasa_quiz_lessons(z.id) ql where ql.lesson_id = p_lesson);
$$;

-- grants: signed-in users only; the helper is internal
revoke all on function public.hasa_can_read_lesson(uuid) from public, anon, authenticated;
do $$ declare f text; begin
  foreach f in array array['hasa_lesson_practice(uuid)', 'hasa_practice_check(uuid, text)', 'hasa_lesson_quizzes(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
