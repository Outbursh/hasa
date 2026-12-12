-- 0007 Hasa gradebook: roll each student's quiz scores and manual marks into component, term and final grades.
-- Target: Supabase project ryanmyywhrcdgdbdzwup (shared with Chainage production). Chainage tables are not touched.
--
-- State when written (2026-12-13): one Hasa course (ME 322L), zero published quizzes, zero grades. So the id back-fill
-- below touches exactly one course and there is no live grade data to disturb.
--
-- What it adds:
--   1. Stable ids on grading terms/components (so a quiz->component link and stored grades survive a rename).
--      `hasa_grading_ok` is widened to also reject duplicate ids; ids stay OPTIONAL (client + back-fill supply them),
--      so no existing writer breaks.
--   2. hasa_quizzes.component_id (text) — which grading component a quiz feeds. Null = feeds nothing (ungraded practice).
--   3. hasa_grades — a teacher's manual score (0..100) per student per component. Overrides the quiz average for that
--      component. Teacher-only (RLS); students never read it here.
--   4. hasa_gradebook(course) — per active student, per component: the manual score, the quiz average (missed quizzes are
--      EXCUSED = excluded from the average, Earl's choice), and the effective score (manual wins, else quiz average).
--      Term and final grades are composed on the client from the scheme weights (lib/grading.ts), over components that
--      have a score.
--
-- Rollback:
--   drop function if exists public.hasa_gradebook(uuid);
--   drop table if exists public.hasa_grades;
--   alter table public.hasa_quizzes drop column if exists component_id;
--   -- (hasa_grading_ok's widening is harmless; to restore the old body, re-run migration 0003's definition.)

-- ---------------------------------------------------------------- 1) grading ids (optional, unique)
create or replace function public.hasa_grading_ok(g jsonb) returns boolean
language plpgsql immutable set search_path = public as $$
declare t jsonb; c jsonb; s numeric; ts numeric := 0;
  term_ids text[] := '{}'; comp_ids text[] := '{}'; tid text; cid text;
begin
  if g is null or jsonb_typeof(g) <> 'object' or jsonb_typeof(g->'terms') <> 'array' then return false; end if;
  if jsonb_array_length(g->'terms') not between 1 and 6 then return false; end if;
  if coalesce(g->>'final_mode', '') not in ('average', 'weighted') then return false; end if;
  for t in select * from jsonb_array_elements(g->'terms') loop
    if coalesce(trim(t->>'name'), '') = '' or length(t->>'name') > 40 then return false; end if;
    tid := t->>'id';
    if tid is not null then
      if length(tid) not between 1 and 40 or tid = any(term_ids) then return false; end if;
      term_ids := term_ids || tid;
    end if;
    if jsonb_typeof(t->'components') <> 'array' or jsonb_array_length(t->'components') not between 1 and 10 then return false; end if;
    s := 0;
    for c in select * from jsonb_array_elements(t->'components') loop
      if coalesce(trim(c->>'name'), '') = '' or length(c->>'name') > 60 or jsonb_typeof(c->'weight') <> 'number'
         or (c->>'weight')::numeric < 0 or (c->>'weight')::numeric > 100 then return false; end if;
      cid := c->>'id';
      if cid is not null then
        if length(cid) not between 1 and 40 or cid = any(comp_ids) then return false; end if;
        comp_ids := comp_ids || cid;
      end if;
      s := s + (c->>'weight')::numeric;
    end loop;
    if abs(s - 100) > 0.01 then return false; end if;
    if g->>'final_mode' = 'weighted' then
      if jsonb_typeof(t->'weight') <> 'number' then return false; end if;
      ts := ts + (t->>'weight')::numeric;
    end if;
  end loop;
  if g->>'final_mode' = 'weighted' and abs(ts - 100) > 0.01 then return false; end if;
  return true;
end $$;

-- Back-fill a stable id onto every term and component that lacks one, preserving order.
update public.hasa_courses c
set grading = jsonb_set(
  c.grading,
  '{terms}',
  (
    select jsonb_agg(
      (case when t->'id' is null then t || jsonb_build_object('id', 't_' || substr(md5(random()::text || coalesce(t->>'name','') || ti::text), 1, 12)) else t end)
      || jsonb_build_object(
          'components',
          (
            select jsonb_agg(
              case when comp->'id' is null then comp || jsonb_build_object('id', 'c_' || substr(md5(random()::text || coalesce(comp->>'name','') || ti::text || ci::text), 1, 12)) else comp end
              order by ci
            )
            from jsonb_array_elements(t->'components') with ordinality as ec(comp, ci)
          )
      )
      order by ti
    )
    from jsonb_array_elements(c.grading->'terms') with ordinality as et(t, ti)
  )
)
where c.grading is not null
  and exists (
    select 1 from jsonb_array_elements(c.grading->'terms') tt
    where tt->'id' is null
       or exists (select 1 from jsonb_array_elements(tt->'components') cc where cc->'id' is null)
  );

-- ---------------------------------------------------------------- 2) quiz -> component link
alter table public.hasa_quizzes add column if not exists component_id text
  check (component_id is null or length(component_id) between 1 and 40);

-- ---------------------------------------------------------------- 3) manual component scores
create table if not exists public.hasa_grades (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.hasa_courses(id) on delete cascade,
  user_id uuid not null references public.hasa_profiles(id) on delete cascade,
  component_id text not null check (length(component_id) between 1 and 40),
  score numeric check (score is null or (score >= 0 and score <= 100)),
  note text check (note is null or length(note) <= 300),
  updated_by uuid references public.hasa_profiles(id) on delete set null default auth.uid(),
  updated_at timestamptz not null default now(),
  unique (course_id, user_id, component_id)
);
alter table public.hasa_grades enable row level security;
create index if not exists hasa_grades_course_idx on public.hasa_grades(course_id);
revoke all on public.hasa_grades from anon;

drop trigger if exists hasa_grades_touch on public.hasa_grades;
create trigger hasa_grades_touch before update on public.hasa_grades for each row execute function public.hasa_touch();

-- Only the course's teachers can read or write its grades.
drop policy if exists hasa_grades_teacher on public.hasa_grades;
create policy hasa_grades_teacher on public.hasa_grades for all to authenticated
  using (public.hasa_is_teacher_of(course_id)) with check (public.hasa_is_teacher_of(course_id));

-- ---------------------------------------------------------------- 4) roll-up (teacher only)
-- One row per active student per grading component. Missed quizzes are EXCUSED: a student who never finalized a given
-- quiz simply isn't counted in that component's average (only quizzes they actually took count). A manual score, when
-- present, overrides the quiz average for that component.
create or replace function public.hasa_gradebook(p_course uuid)
returns table (
  user_id uuid, first_name text, last_name text,
  component_id text, manual_score numeric, quiz_avg numeric,
  quizzes_counted int, quizzes_total int, effective numeric
)
language sql stable security definer set search_path = public as $$
  with allowed as (select public.hasa_is_teacher_of(p_course) as ok),
  students as (
    select e.user_id, p.first_name, p.last_name
    from public.hasa_enrollments e
    join public.hasa_profiles p on p.id = e.user_id
    where e.course_id = p_course and e.status = 'active'
  ),
  comps as (
    select (c->>'id') as component_id
    from public.hasa_courses co,
         lateral jsonb_array_elements(co.grading->'terms') t,
         lateral jsonb_array_elements(t->'components') c
    where co.id = p_course and (c->>'id') is not null
  ),
  quiz_comp as (
    select q.id as quiz_id, q.component_id
    from public.hasa_quizzes q
    where q.course_id = p_course and q.component_id is not null and q.published
  ),
  best as (  -- each student's best finalized percentage for each quiz they attempted
    select s.user_id, qc.component_id, qc.quiz_id,
           max((ses.score / nullif(ses.total, 0)) * 100) as pct
    from students s
    join quiz_comp qc on true
    join public.hasa_quiz_sessions ses
      on ses.quiz_id = qc.quiz_id and ses.user_id = s.user_id
     and ses.submitted_at is not null and ses.total is not null and ses.total > 0
    group by s.user_id, qc.component_id, qc.quiz_id
  ),
  qavg as (  -- average over the quizzes the student actually took (missed = excused = excluded)
    select user_id, component_id, round(avg(pct), 2) as quiz_avg, count(*)::int as quizzes_counted
    from best group by user_id, component_id
  ),
  qtotal as (
    select component_id, count(*)::int as quizzes_total from quiz_comp group by component_id
  ),
  manual as (
    select g.user_id, g.component_id, g.score from public.hasa_grades g where g.course_id = p_course
  )
  select st.user_id, st.first_name, st.last_name, cp.component_id,
         m.score as manual_score, qa.quiz_avg,
         coalesce(qa.quizzes_counted, 0) as quizzes_counted,
         coalesce(qt.quizzes_total, 0) as quizzes_total,
         coalesce(m.score, qa.quiz_avg) as effective
  from allowed a
  cross join students st
  cross join comps cp
  left join manual m on m.user_id = st.user_id and m.component_id = cp.component_id
  left join qavg qa on qa.user_id = st.user_id and qa.component_id = cp.component_id
  left join qtotal qt on qt.component_id = cp.component_id
  where a.ok
  order by st.last_name, st.first_name, cp.component_id;
$$;
-- Lock it to signed-in users (the PUBLIC default grant would otherwise let anon call it; the function still returns
-- nothing to a non-teacher, but this clears the advisor and keeps it off the anon REST surface).
revoke all on function public.hasa_gradebook(uuid) from public, anon;
grant execute on function public.hasa_gradebook(uuid) to authenticated;
