-- 0004 Hasa: the teacher accepts students before they're in the class.
-- Joining with a code creates a PENDING enrollment; pending (and declined) students are not members, so they can't see
-- lessons or quizzes (hasa_is_member_of only counts 'active'). Per-course switch hasa_courses.join_approval (default on).
-- Dropped or declined students who join again go back to pending (when approval is on).
-- Target: Supabase project ryanmyywhrcdgdbdzwup (shared with Chainage production). Chainage tables are not touched.
-- Existing rows keep their status ('active' / 'dropped').
--
-- Rollback:
--   update public.hasa_enrollments set status = 'dropped' where status in ('pending', 'declined');
--   alter table public.hasa_enrollments drop constraint hasa_enrollments_status_check;
--   alter table public.hasa_enrollments add constraint hasa_enrollments_status_check check (status in ('active', 'dropped'));
--   alter table public.hasa_enrollments drop column if exists decided_at, drop column if exists decided_by;
--   alter table public.hasa_courses drop column if exists join_approval;
--   drop function if exists public.hasa_my_join_requests();
--   (then re-create hasa_join_course from 0001)

alter table public.hasa_enrollments drop constraint if exists hasa_enrollments_status_check;
alter table public.hasa_enrollments add constraint hasa_enrollments_status_check check (status in ('pending', 'active', 'declined', 'dropped'));
alter table public.hasa_enrollments add column if not exists decided_at timestamptz;
alter table public.hasa_enrollments add column if not exists decided_by uuid references public.hasa_profiles(id) on delete set null;
alter table public.hasa_courses add column if not exists join_approval boolean not null default true;

-- record who accepted/declined and when (only when the status actually changes)
create or replace function public.hasa_enrollment_decided() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('active', 'declined', 'dropped') then
    new.decided_at := now();
    new.decided_by := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists hasa_enrollments_decided on public.hasa_enrollments;
create trigger hasa_enrollments_decided before update on public.hasa_enrollments for each row execute function public.hasa_enrollment_decided();

create or replace function public.hasa_join_course(p_code text, p_section uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.hasa_courses; v_status text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform public.hasa_ensure_profile();
  select * into c from public.hasa_courses where join_code = upper(trim(p_code)) and not archived;
  if not found then raise exception 'invalid_code'; end if;
  if not c.join_open then raise exception 'join_closed'; end if;
  if p_section is not null and not exists (select 1 from public.hasa_sections where id = p_section and course_id = c.id) then
    raise exception 'invalid_section';
  end if;
  v_status := case when c.join_approval and not public.hasa_is_teacher_of(c.id) then 'pending' else 'active' end;
  insert into public.hasa_enrollments (course_id, user_id, section_id, status, joined_at)
  values (c.id, auth.uid(), p_section, v_status, now())
  on conflict (course_id, user_id) do update
    set status = case when public.hasa_enrollments.status = 'active' then 'active' else excluded.status end,
        section_id = coalesce(excluded.section_id, public.hasa_enrollments.section_id),
        joined_at = case when public.hasa_enrollments.status = 'active' then public.hasa_enrollments.joined_at else now() end;
  return c.id;
end $$;

-- The signed-in student's requests that aren't active yet (they can't read those courses directly).
create or replace function public.hasa_my_join_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'course_id', c.id, 'code', c.code, 'title', c.title, 'term', c.term, 'school', c.school, 'status', e.status,
    'section', (select name from public.hasa_sections s where s.id = e.section_id),
    'teacher', (select coalesce(p.full_name, p.email) from public.hasa_profiles p where p.id = c.owner_id),
    'requested_at', e.joined_at, 'decided_at', e.decided_at
  ) order by e.joined_at desc), '[]'::jsonb)
  from public.hasa_enrollments e join public.hasa_courses c on c.id = e.course_id
  where e.user_id = auth.uid() and e.status in ('pending', 'declined') and not c.archived;
$$;

revoke all on function public.hasa_my_join_requests() from public, anon;
grant execute on function public.hasa_my_join_requests() to authenticated;
revoke all on function public.hasa_join_course(text, uuid) from public, anon;
grant execute on function public.hasa_join_course(text, uuid) to authenticated;
