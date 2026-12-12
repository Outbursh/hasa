-- ALREADY APPLIED to Supabase project ryanmyywhrcdgdbdzwup as migration
-- 20261121054317 "hasa_0001_core". Recovered verbatim on 2026-12-12 from
-- supabase_migrations.schema_migrations.statements. Kept here as the record; do not re-run.

-- Hasa core: profiles, courses, sections, enrollments, weeks, lessons.
-- Lives beside Chainage in the same project; every table is prefixed hasa_ and has RLS.

create table if not exists public.hasa_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  first_name text,
  last_name text,
  full_name text,
  school text,
  platform_role text not null default 'student' check (platform_role in ('student','teacher','admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hasa_profiles enable row level security;

create or replace function public.hasa_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hasa_profiles where id = auth.uid() and platform_role = 'admin');
$$;
create or replace function public.hasa_can_teach() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hasa_profiles where id = auth.uid() and platform_role in ('teacher','admin'));
$$;

create table if not exists public.hasa_courses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.hasa_profiles(id),
  code text not null,
  title text not null,
  term text,
  school text,
  description text,
  join_code text not null unique,
  join_open boolean not null default true,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hasa_courses enable row level security;

create table if not exists public.hasa_course_staff (
  course_id uuid not null references public.hasa_courses(id) on delete cascade,
  user_id uuid not null references public.hasa_profiles(id) on delete cascade,
  role text not null default 'co_teacher' check (role in ('owner','co_teacher')),
  added_at timestamptz not null default now(),
  primary key (course_id, user_id)
);
alter table public.hasa_course_staff enable row level security;

create table if not exists public.hasa_sections (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.hasa_courses(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (course_id, name)
);
alter table public.hasa_sections enable row level security;

create table if not exists public.hasa_enrollments (
  course_id uuid not null references public.hasa_courses(id) on delete cascade,
  user_id uuid not null references public.hasa_profiles(id) on delete cascade,
  section_id uuid references public.hasa_sections(id) on delete set null,
  status text not null default 'active' check (status in ('active','dropped')),
  joined_at timestamptz not null default now(),
  primary key (course_id, user_id)
);
alter table public.hasa_enrollments enable row level security;

create or replace function public.hasa_is_teacher_of(p_course uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.hasa_is_admin()
      or exists (select 1 from public.hasa_courses c where c.id = p_course and c.owner_id = auth.uid())
      or exists (select 1 from public.hasa_course_staff s where s.course_id = p_course and s.user_id = auth.uid());
$$;
create or replace function public.hasa_is_member_of(p_course uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.hasa_is_teacher_of(p_course)
      or exists (select 1 from public.hasa_enrollments e where e.course_id = p_course and e.user_id = auth.uid() and e.status = 'active');
$$;

create table if not exists public.hasa_weeks (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.hasa_courses(id) on delete cascade,
  number int not null check (number between 0 and 60),
  title text not null default '',
  summary text,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, number)
);
alter table public.hasa_weeks enable row level security;

create table if not exists public.hasa_lessons (
  id uuid primary key default gen_random_uuid(),
  week_id uuid not null references public.hasa_weeks(id) on delete cascade,
  course_id uuid not null references public.hasa_courses(id) on delete cascade,
  position int not null default 0,
  title text not null default 'Untitled lesson',
  blocks jsonb not null default '[]'::jsonb,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hasa_lessons enable row level security;
create index if not exists hasa_lessons_week_idx on public.hasa_lessons(week_id, position);

create table if not exists public.hasa_teacher_requests (
  user_id uuid primary key references public.hasa_profiles(id) on delete cascade,
  school text not null,
  subjects text,
  note text,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.hasa_profiles(id)
);
alter table public.hasa_teacher_requests enable row level security;

create or replace function public.hasa_touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['hasa_profiles','hasa_courses','hasa_weeks','hasa_lessons'] loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before update on public.%I for each row execute function public.hasa_touch()', t, t);
  end loop;
end $$;

create or replace function public.hasa_guard_role() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.platform_role is distinct from old.platform_role
     and coalesce(current_setting('hasa.role_change', true), '') <> 'ok'
     and not public.hasa_is_admin() then
    raise exception 'not_allowed';
  end if;
  new.id := old.id; new.email := old.email;
  return new;
end $$;
drop trigger if exists hasa_profiles_guard on public.hasa_profiles;
create trigger hasa_profiles_guard before update on public.hasa_profiles for each row execute function public.hasa_guard_role();

create or replace function public.hasa_course_defaults() returns trigger language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if tg_op = 'INSERT' then
    new.owner_id := auth.uid();
    loop
      v := upper(substr(translate(encode(extensions.gen_random_bytes(6), 'base64'), '+/=0O1Il', 'XYZABCDE'), 1, 6));
      exit when not exists (select 1 from public.hasa_courses where join_code = v);
    end loop;
    new.join_code := v;
  else
    new.owner_id := old.owner_id;
    if new.join_code is distinct from old.join_code and coalesce(current_setting('hasa.code_change', true), '') <> 'ok' then
      new.join_code := old.join_code;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists hasa_courses_defaults on public.hasa_courses;
create trigger hasa_courses_defaults before insert or update on public.hasa_courses for each row execute function public.hasa_course_defaults();

create or replace function public.hasa_lesson_course() returns trigger language plpgsql security definer set search_path = public as $$
begin
  select course_id into new.course_id from public.hasa_weeks where id = new.week_id;
  return new;
end $$;
drop trigger if exists hasa_lessons_course on public.hasa_lessons;
create trigger hasa_lessons_course before insert or update of week_id on public.hasa_lessons for each row execute function public.hasa_lesson_course();

drop policy if exists hasa_profiles_select on public.hasa_profiles;
create policy hasa_profiles_select on public.hasa_profiles for select using (
  id = auth.uid() or public.hasa_is_admin()
  or exists (select 1 from public.hasa_enrollments e where e.user_id = hasa_profiles.id and public.hasa_is_teacher_of(e.course_id))
  or exists (select 1 from public.hasa_courses c where c.owner_id = hasa_profiles.id and public.hasa_is_member_of(c.id))
);
drop policy if exists hasa_profiles_update on public.hasa_profiles;
create policy hasa_profiles_update on public.hasa_profiles for update using (id = auth.uid() or public.hasa_is_admin()) with check (id = auth.uid() or public.hasa_is_admin());

drop policy if exists hasa_courses_select on public.hasa_courses;
create policy hasa_courses_select on public.hasa_courses for select using (public.hasa_is_member_of(id));
drop policy if exists hasa_courses_insert on public.hasa_courses;
create policy hasa_courses_insert on public.hasa_courses for insert with check (public.hasa_can_teach());
drop policy if exists hasa_courses_update on public.hasa_courses;
create policy hasa_courses_update on public.hasa_courses for update using (public.hasa_is_teacher_of(id)) with check (public.hasa_is_teacher_of(id));
drop policy if exists hasa_courses_delete on public.hasa_courses;
create policy hasa_courses_delete on public.hasa_courses for delete using (owner_id = auth.uid() or public.hasa_is_admin());

drop policy if exists hasa_staff_select on public.hasa_course_staff;
create policy hasa_staff_select on public.hasa_course_staff for select using (public.hasa_is_member_of(course_id));
drop policy if exists hasa_staff_write on public.hasa_course_staff;
create policy hasa_staff_write on public.hasa_course_staff for all
  using (exists (select 1 from public.hasa_courses c where c.id = course_id and (c.owner_id = auth.uid() or public.hasa_is_admin())))
  with check (exists (select 1 from public.hasa_courses c where c.id = course_id and (c.owner_id = auth.uid() or public.hasa_is_admin())));

drop policy if exists hasa_sections_select on public.hasa_sections;
create policy hasa_sections_select on public.hasa_sections for select using (public.hasa_is_member_of(course_id));
drop policy if exists hasa_sections_write on public.hasa_sections;
create policy hasa_sections_write on public.hasa_sections for all using (public.hasa_is_teacher_of(course_id)) with check (public.hasa_is_teacher_of(course_id));

drop policy if exists hasa_enroll_select on public.hasa_enrollments;
create policy hasa_enroll_select on public.hasa_enrollments for select using (user_id = auth.uid() or public.hasa_is_teacher_of(course_id));
drop policy if exists hasa_enroll_update on public.hasa_enrollments;
create policy hasa_enroll_update on public.hasa_enrollments for update using (public.hasa_is_teacher_of(course_id)) with check (public.hasa_is_teacher_of(course_id));
drop policy if exists hasa_enroll_delete on public.hasa_enrollments;
create policy hasa_enroll_delete on public.hasa_enrollments for delete using (public.hasa_is_teacher_of(course_id));

drop policy if exists hasa_weeks_select on public.hasa_weeks;
create policy hasa_weeks_select on public.hasa_weeks for select using (public.hasa_is_teacher_of(course_id) or (published and public.hasa_is_member_of(course_id)));
drop policy if exists hasa_weeks_write on public.hasa_weeks;
create policy hasa_weeks_write on public.hasa_weeks for all using (public.hasa_is_teacher_of(course_id)) with check (public.hasa_is_teacher_of(course_id));

drop policy if exists hasa_lessons_select on public.hasa_lessons;
create policy hasa_lessons_select on public.hasa_lessons for select using (
  public.hasa_is_teacher_of(course_id)
  or (published and public.hasa_is_member_of(course_id) and exists (select 1 from public.hasa_weeks w where w.id = week_id and w.published)));
drop policy if exists hasa_lessons_write on public.hasa_lessons;
create policy hasa_lessons_write on public.hasa_lessons for all using (public.hasa_is_teacher_of(course_id)) with check (public.hasa_is_teacher_of(course_id));

drop policy if exists hasa_treq_select on public.hasa_teacher_requests;
create policy hasa_treq_select on public.hasa_teacher_requests for select using (user_id = auth.uid() or public.hasa_is_admin());

create or replace function public.hasa_ensure_profile() returns public.hasa_profiles
language plpgsql security definer set search_path = public as $$
declare u auth.users; p public.hasa_profiles; v_admin boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into p from public.hasa_profiles where id = auth.uid();
  if found then return p; end if;
  select * into u from auth.users where id = auth.uid();
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin') into v_admin;
  insert into public.hasa_profiles (id, email, first_name, last_name, full_name, platform_role)
  values (u.id, u.email,
          coalesce(u.raw_user_meta_data->>'first_name', (select first_name from public.profiles where id = u.id)),
          coalesce(u.raw_user_meta_data->>'last_name', (select last_name from public.profiles where id = u.id)),
          coalesce(u.raw_user_meta_data->>'full_name', (select full_name from public.profiles where id = u.id)),
          case when v_admin then 'admin' else 'student' end)
  returning * into p;
  return p;
end $$;

create or replace function public.hasa_join_course(p_code text, p_section uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare c public.hasa_courses;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform public.hasa_ensure_profile();
  select * into c from public.hasa_courses where join_code = upper(trim(p_code)) and not archived;
  if not found then raise exception 'invalid_code'; end if;
  if not c.join_open then raise exception 'join_closed'; end if;
  if p_section is not null and not exists (select 1 from public.hasa_sections where id = p_section and course_id = c.id) then
    raise exception 'invalid_section';
  end if;
  insert into public.hasa_enrollments (course_id, user_id, section_id) values (c.id, auth.uid(), p_section)
  on conflict (course_id, user_id) do update set status = 'active', section_id = coalesce(excluded.section_id, public.hasa_enrollments.section_id);
  return c.id;
end $$;

create or replace function public.hasa_preview_course(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'code', c.code, 'title', c.title, 'term', c.term, 'school', c.school, 'join_open', c.join_open,
    'teacher', (select coalesce(p.full_name, p.email) from public.hasa_profiles p where p.id = c.owner_id),
    'sections', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name) from public.hasa_sections s where s.course_id = c.id), '[]'::jsonb))
  from public.hasa_courses c where c.join_code = upper(trim(p_code)) and not c.archived and auth.uid() is not null;
$$;

create or replace function public.hasa_new_join_code(p_course uuid) returns text
language plpgsql security definer set search_path = public as $$
declare v text;
begin
  if not public.hasa_is_teacher_of(p_course) then raise exception 'not_allowed'; end if;
  loop
    v := upper(substr(translate(encode(extensions.gen_random_bytes(6), 'base64'), '+/=0O1Il', 'XYZABCDE'), 1, 6));
    exit when not exists (select 1 from public.hasa_courses where join_code = v);
  end loop;
  perform set_config('hasa.code_change', 'ok', true);
  update public.hasa_courses set join_code = v where id = p_course;
  return v;
end $$;

create or replace function public.hasa_request_teacher(p_school text, p_subjects text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if coalesce(trim(p_school), '') = '' then raise exception 'school_required'; end if;
  perform public.hasa_ensure_profile();
  insert into public.hasa_teacher_requests (user_id, school, subjects, note) values (auth.uid(), trim(p_school), p_subjects, p_note)
  on conflict (user_id) do update set school = excluded.school, subjects = excluded.subjects, note = excluded.note,
    status = case when public.hasa_teacher_requests.status = 'approved' then 'approved' else 'pending' end, created_at = now();
  update public.hasa_profiles set school = trim(p_school) where id = auth.uid();
end $$;

create or replace function public.hasa_decide_teacher(p_user uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.hasa_is_admin() then raise exception 'not_allowed'; end if;
  update public.hasa_teacher_requests set status = case when p_approve then 'approved' else 'declined' end, decided_at = now(), decided_by = auth.uid()
   where user_id = p_user;
  if p_approve then
    perform set_config('hasa.role_change', 'ok', true);
    update public.hasa_profiles set platform_role = 'teacher' where id = p_user and platform_role = 'student';
  end if;
end $$;

revoke all on function public.hasa_decide_teacher(uuid, boolean) from public, anon;
revoke all on function public.hasa_new_join_code(uuid) from public, anon;
grant execute on function public.hasa_ensure_profile() to authenticated;
grant execute on function public.hasa_join_course(text, uuid) to authenticated;
grant execute on function public.hasa_preview_course(text) to authenticated;
grant execute on function public.hasa_new_join_code(uuid) to authenticated;
grant execute on function public.hasa_request_teacher(text, text, text) to authenticated;
grant execute on function public.hasa_decide_teacher(uuid, boolean) to authenticated;

do $mig$
declare d text := pg_get_functiondef('public.handle_new_user'::regproc);
begin
  if position('hasa' in d) = 0 then
    d := replace(d, E'begin\n  insert into public.profiles',
      E'begin\n  if new.raw_user_meta_data->>''app'' = ''hasa'' then return new; end if;\n  insert into public.profiles');
    if position('hasa' in d) = 0 then raise exception 'handle_new_user patch did not apply'; end if;
    execute d;
  end if;
end $mig$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hasa-media', 'hasa-media', true, 5242880, array['image/png','image/jpeg','image/gif','image/webp','image/svg+xml'])
on conflict (id) do nothing;
drop policy if exists hasa_media_insert on storage.objects;
create policy hasa_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'hasa-media' and public.hasa_is_teacher_of(((storage.foldername(name))[1])::uuid));
drop policy if exists hasa_media_delete on storage.objects;
create policy hasa_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'hasa-media' and public.hasa_is_teacher_of(((storage.foldername(name))[1])::uuid));
