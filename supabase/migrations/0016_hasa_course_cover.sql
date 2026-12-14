-- 0016 Hasa: course cover pictures (Earl, 2026-12-14: "something like pictures for courses like in coursera").
-- hasa_courses.cover_url: public URL of the picture the teacher uploaded to the hasa-media bucket (<course_id>/cover/<file>,
-- already allowed for that course's teachers by the hasa_media_insert policy). Empty = the app draws a banig-pattern cover
-- with the course code. Teachers set it through the existing hasa_courses_update policy.
-- Additive (no drop, no row changes). Undo: alter table public.hasa_courses drop column if exists cover_url;
alter table public.hasa_courses add column if not exists cover_url text
  check (cover_url is null or (length(cover_url) <= 600 and cover_url ~ '^https://[a-z0-9.-]+\.supabase\.co/storage/v1/object/public/hasa-media/'));
