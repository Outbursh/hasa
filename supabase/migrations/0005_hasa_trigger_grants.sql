-- 0005 Hasa: trigger-only functions from 0003/0004 shouldn't be callable through the API (security advisor 0028/0029).
-- Postgres checks EXECUTE on a trigger function only when the trigger is created, so the triggers keep working.
-- Rollback: grant execute on these three functions to anon, authenticated.
revoke all on function public.hasa_enrollment_decided() from public, anon, authenticated;
revoke all on function public.hasa_question_course() from public, anon, authenticated;
revoke all on function public.hasa_quiz_check_range() from public, anon, authenticated;
