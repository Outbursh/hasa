# Hasa — handoff

Read this first in every session. Keep it current after each meaningful step (commit and push).

## Purpose
Hasa ("to sharpen") is a multi-teacher learning platform that grew out of Chainage (CE 212 Elementary Surveying, TUP Visayas).
Teachers create courses, write weekly lessons and (Stage B) run quizzes that resist cheating and AI dependency.
Students join with a 6-character course code. Live at https://hasa-two.vercel.app (hasa.vercel.app was already taken by another Vercel user; custom domain later: hasa.ph or gethasa.com).

## History
- 2026-11-21: Stage A built in a cloud session; migration `hasa_0001_core` applied. Stage B (question bank, quiz engine,
  runner) built and committed locally only. Neither was pushed (the repo wasn't reachable) and that build machine was later cleared.
- 2026-12-12: Repo created by Earl. Stage A **app rebuilt from scratch** against the already-applied database;
  `supabase/migrations/0001_hasa_core.sql` recovered byte-for-byte from `supabase_migrations.schema_migrations`
  (md5 of the body matches the stored statement). Stage B code is lost and must be rebuilt.

## Architecture
- Next.js 16 (App Router) on Vercel. Pages are client components that talk to Supabase directly with the publishable key;
  **security comes from Row Level Security**, not from the frontend.
- Supabase project `ryanmyywhrcdgdbdzwup` — **this is Chainage's production project** (shared). Hasa tables are all prefixed `hasa_`.
  Chainage tables are untouched; Chainage keeps running from Outbursh/chainage at chainage-nu.vercel.app.
- Auth is shared: a Chainage account signs in to Hasa with the same email and password (a password change applies to both).
  `hasa_ensure_profile()` creates the Hasa profile on first sign-in (Chainage admin → Hasa admin).
  Sign-ups made in Hasa carry `app: "hasa"` metadata, and Chainage's `handle_new_user` skips them (checked 2026-12-12, still in place
  after Chainage migration `0015_lock_profile_role`). Chainage's auto-confirm trigger means new accounts are usable immediately.
- Lesson images: public Storage bucket `hasa-media` (5 MB, images only), path `<course_id>/<lesson_id>/<file>`; only that course's teachers can upload/delete.
- Env vars (Vercel, all environments): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_KEY` (sb_publishable_…). See `.env.example`.

## Data model (supabase/migrations/0001_hasa_core.sql)
- `hasa_profiles` (platform_role: student | teacher | admin; role changes only by admin or the approval RPC — trigger `hasa_guard_role`)
- `hasa_teacher_requests` → approved/declined by an admin in /admin (`hasa_decide_teacher`)
- `hasa_courses` (owner + unique 6-char `join_code`, set server-side by trigger; regenerated only via `hasa_new_join_code`),
  `hasa_course_staff` (co-teachers; no UI yet), `hasa_sections`
- `hasa_enrollments` (join only through `hasa_join_course(code, section)`; teacher can move section / drop / restore)
- `hasa_weeks` (number 0–60 unique per course, published flag) → `hasa_lessons` (blocks jsonb, position, published flag)
- Students see a lesson only if the lesson AND its week are published.
- Helpers: `hasa_is_admin`, `hasa_can_teach`, `hasa_is_teacher_of(course)`, `hasa_is_member_of(course)`, `hasa_preview_course(code)`.

## App map
| Route | What |
|---|---|
| `/` | Landing (redirects signed-in users to /dashboard) |
| `/login`, `/signup`, `/forgot`, `/reset` | Auth. `?next=` is honoured (in-app paths only) |
| `/dashboard` | Join box, Teaching (create course), Enrolled, teacher-access request, archived toggle |
| `/join?code=` | Course preview + section choice (required if the course has sections) |
| `/c/[id]` | Teacher tabs: Weeks & lessons · Students (roster, CSV) · Sections & joining (code, link, sections, details, archive, delete) · Student view. Students: published weeks/lessons |
| `/c/[id]/lesson/[lessonId]` | Lesson reader with prev/next across weeks |
| `/c/[id]/edit/[lessonId]` | Lesson editor: blocks, live preview, autosave 30 s, Ctrl+S, unsaved-changes guard, publish |
| `/admin` | Teacher requests, users (role student↔teacher), all courses |
| `/account` | Name, school, password |

## Test-account vault (live on main, 2026-12-12)
- `/vault` (admin only, link in header). Earl asked for test-account logins to be saved automatically, from the real
  sign-up flow, on several devices (responsive testing), with random emails. Real users' passwords are never captured
  (Claude declined capturing all passwords; Earl agreed to this design).
- Crypto (lib/vault.ts): RSA-OAEP 2048 key pair; private key sealed with AES-GCM under PBKDF2-SHA256 (600k) of the vault
  password; each entry = AES-GCM payload + RSA-wrapped key. Database holds ciphertext only. Forgot vault password → reset (data lost).
- Capture: "Turn on" in the vault makes a random 256-bit key, stores only its SHA-256 (`capture_token_hash`,
  `capture_expires_at` ≤ 3 h, UI uses 2 h) and shows a QR/link `/signup#capture=<key>`. A device that opens it calls
  `hasa_vault_capture_info(key)` (anon OK) to get the public key + formats, keeps them in localStorage `hasa.testCapture`,
  (no banner on /signup: removed 2026-12-12 at Earl's request, as unprofessional). After a successful sign-up with a session it encrypts {email, password, names} and calls
  `hasa_vault_capture(key, …)`: key must match and be unexpired, account < 15 min old, and (if any) match a format.
  No checkbox: saving is automatic (Earl's choice). "Turn off" clears the hash → every device stops at once.
- Optional formats (`capture_patterns`, up to 10, `*` wildcard, fixed domain, ≥ 3 fixed chars before @) narrow capture;
  empty = any email. Rule in `hasa_vault_pattern_ok` (check constraint), mirrored in `lib/vault.ts`.
- Delete test account: `hasa_vault_delete_account` only for vault entries; refuses admins, Chainage-profile and course-owner accounts.
- Migration `supabase/migrations/0002_hasa_vault.sql`; dry run `supabase/tests/0002_vault_dryrun.sql` (45 passed, 0 failed,
  rolled back). Browser/DB SHA-256 checked identical. Applied 2026-12-12 as migration 20261212021809 `hasa_0002_vault` (Earl said go); security advisor: nothing new beyond the intended anon access to `hasa_vault_capture_info`.
  Stage B's migration becomes 0003.

## Onboarding (2026-12-12)
- `/guide` (public): Getting-started guide with Student / Teacher tabs (+ Admin tab for admins). Header "Guide" link.
- Dashboard `components/WelcomeChecklist.tsx`: per-role checklist; auto-ticks what Hasa can see (name set, joined,
  lesson opened, course/sections/lessons/published, pending teacher requests, vault set up); the rest ticked by hand.
  Dismiss and manual ticks are kept in localStorage per user (`hasa.welcome.*`, `hasa.seenLesson.<uid>`).

## First course: ME 322L (2026-12-12)
- Source: TUP Visayas ME 322L learning module (Drive folder "ME 322L ME LABORATORY 1", compiled by Engr. A. P. Villanueva).
  It is marked "not for reproduction", so lesson text, examples and figures are original; only formulas/instrument facts come from it.
- Content as code: `scripts/me322l_week1_content.py` → `supabase/seed/me322l_week1.sql` (asserts every number);
  figures from `scripts/me322l_week1_figures.py` → `public/lessons/me322l/*.svg` (served by the app, referenced as /lessons/...).
- Seed runs as the owner through RLS and is additive (fills only empty fields, adds missing weeks/lessons). Run 2026-12-12 on Earl's existing ME 322L (id 5fb459ff-2ecd-49a6-becd-923f07c51350, term "2nd Term", 1 section): Week 1 titled, 6 draft lessons added after his empty "Untitled lesson", Weeks 2–3 added hidden.
- Module errata found (Week 1 example): Durand result printed "35.2.82" (correct 35.28); Simpson applied to 7 strips (odd, invalid).

## Stage B: grading + lesson-range quizzes (branch `quizzes`, 2026-12-12)
- Why: Chainage keys questions, settings, attempts and make-ups by **week number**, so topics spanning weeks (e.g. leveling over
  Weeks 7, 8 and 10) needed patching ("irregular quizzes"). In Hasa a quiz is its own object covering **start lesson → end lesson**
  (course order = week number, then position; backwards picks are normalised), drawing random active questions tagged to those lessons.
- Migration `supabase/migrations/0003_hasa_grading_quizzes.sql`; dry run `supabase/tests/0003_quiz_dryrun.sql` (23/0, rolled back).
  **Check whether 0003 has been applied** (list migrations) before relying on it.
- Grading: `hasa_courses.grading` jsonb (validated by `hasa_grading_ok`): terms → parts with weights summing to 100; final = average
  or weighted terms. Default = module style, 3 terms (Prelim / Midterm / End-term: weekly assessment 70% + exam 30%; final average),
  per Earl. Teacher edits it in the course's **Grading** tab; lesson block type `grading` renders it live (`components/GradingView.tsx`).
- Questions: `hasa_questions` (mc with 2–6 choices / numeric with ± pct or abs tolerance, unit, points, optional seconds, active).
  Teachers only (RLS). Course tab **Question bank**.
- Quizzes: `hasa_quizzes` (range, items, seconds/item, optional overall limit, attempts, leave limit, AI traps, open/close, term,
  published, review_released). Course tab **Quizzes**; results at `/c/[id]/quizzes/[quizId]` (review per attempt, make-up grants, CSV).
- Engine (SECURITY DEFINER; students never read questions or sessions): `hasa_quiz_start` (resume or new; random items; shuffled
  choices; trap = a wrong displayed option / ±20–25% numeric), `hasa_quiz_current` (no answer key), `hasa_quiz_answer` (index must
  match; late = after item time + 5 s grace → recorded, scores 0), `hasa_quiz_report` (open/leave/offline; every reopen after the
  first and each leave/offline = +1 leave; over the limit → finalized 'leave_limit'), `hasa_quiz_results` (review only after release
  or for teachers), `hasa_quiz_student_list`, `hasa_quiz_finalize_expired` (teacher results page calls it).
- Student runner `/c/[id]/quiz/[quizId]`: one item at a time, countdown (server is the judge), auto-submit at 0, leave/offline
  tracking (blur/visibility, online/offline), hidden trap text (`.trap`, aria-hidden).
- Drafts: `scripts/me322l_week1_questions.py` → `supabase/seed/me322l_week1_questions.sql` (22 Week 1 questions, inactive) and swaps
  the orientation lesson's grading text (block w1b009) for the live grading block.
- Not in Stage B (Stage C): attendance gating, check-out QR, gradebook roll-up of quiz scores into terms, number generators.

## Applied 2026-12-12 (Earl's go)
- `hasa_0003_grading_quizzes` + `hasa_0004_join_approval` applied to ryanmyywhrcdgdbdzwup; both test files re-run against the live
  schema: 23/0 and 12/0, rolled back (no dryrun users left). Seed `me322l_week1_questions.sql` run: 22 inactive questions over
  4 lessons; orientation block w1b009 is now the live grading block.
- `0005_hasa_trigger_grants.sql` applied 2026-12-12 (`hasa_0005_trigger_grants`), Earl's go: (revoke API execute on 3 trigger-only functions the advisor
  flags; harmless either way). Older advisor items (hasa_touch search_path, anon-executable 0001 helpers) still open.

## Join approval (branch `quizzes`, 2026-12-12)
- Earl: the teacher accepts students before they're in the class. Migration `supabase/migrations/0004_hasa_join_approval.sql`
  (dry run `supabase/tests/0004_join_approval_dryrun.sql`, 12/0, rolled back). Applied 2026-12-12 (`hasa_0004_join_approval`); live re-run 12/0.
- `hasa_enrollments.status`: pending | active | declined | dropped (+ decided_at / decided_by set by trigger). Joining makes a
  `pending` row when `hasa_courses.join_approval` (default true) and the joiner isn't a teacher; dropped/declined rejoiners go back
  to pending; active stays active. Pending/declined aren't members (no course, lessons or quizzes).
- `hasa_my_join_requests()` lists the student's pending/declined requests (they can't read those courses). Join page shows
  "Request sent"; dashboard shows "Join requests"; roster has "Waiting for approval" (Accept / Decline / Accept all); waiting
  counts on the Students tab and teacher course cards; switch in Sections & joining.

## Brand / logo (branch `brand/hasa-logo`, 2026-12-12)
- Earl approved the logo: single banig-weave mark (diamond, one red strip over one dark strip) + "hasa" in Sora SemiBold, lowercase.
  Colors: ink `#24302B`, banig red `#C8553D`, cream `#F7F1E6`. Lettering is outlined in the SVGs (no font dependency).
- Header uses `public/brand/hasa-header.svg` (thicker weave lines for ~28 px) via `<Logo />` in components/Header.tsx.
- Masters in `public/brand/` (horizontal, stacked, mark, each with `-white`). Icons: `app/favicon.ico`, `app/icon.svg`,
  `app/apple-icon.png`, `public/icon-192/512/512-maskable.png`, `app/manifest.ts`. Link preview: `app/opengraph-image.png`.
  `metadataBase` set to https://hasa-two.vercel.app (change when the custom domain arrives).
- 2026-12-13: app icons enlarged at Earl's request (weave was too small on the Android home screen): diamond now spans ~78% of the
  tile (76% on the maskable icon, inside Android's safe zone), lines 6.5 units. Favicon unchanged.
- Site palette (globals.css) was NOT changed to the logo colors; only the logo assets were added.

## Google sign-in (main, 2026-12-12)
- Why: after a vault capture link was sent to students by mistake (capture was on, no format filter, 0 entries captured;
  Claude turned capture off at Earl's go, 2026-12-12 ~18:11 PHT), Earl wants students on Google sign-in so Hasa never handles their passwords.
- Code: `components/GoogleSignIn.tsx` ("Continue with Google", `prompt=select_account`) on /login and /signup. Returns to
  `/login?next=…`, which forwards signed-in users; failures come back as `#error_description=…` and are shown, then cleared.
  Implicit flow kept (no `flowType: "pkce"`) so password-reset emails still work when opened on another device.
- Needs in the dashboard (Earl): Supabase Auth → Providers → Google ON with a Google Cloud OAuth client (can reuse Brick Down's client:
  add redirect URI `https://ryanmyywhrcdgdbdzwup.supabase.co/auth/v1/callback`); Auth → URL Configuration → Redirect URLs must include
  `https://hasa-two.vercel.app/**` — **check whether it does**; if not, Supabase sends users to the Site URL (Chainage) instead.
- Migration `0006_hasa_google_signin.sql`: Chainage's `handle_new_user` also skips non-email providers, so Google users don't get a
  Chainage profile. Applied 2026-12-12 as `hasa_0006_google_signin` (Earl's go). Rolled-back live check: google_skipped=t,
  email_profiled=t, hasa_skipped=t. Security advisor: nothing new.
- Account linking: Supabase links a Google login to an existing account with the same (confirmed) email, so students keep their progress.
  Caution: Chainage's `auto_confirm_email` trigger confirms every email sign-up without proof of ownership, so an account made with
  someone else's email would be linked when the real owner uses Google. Check whether to stop auto-confirm (affects Chainage).
- Google Cloud: project `hasa-517516` (account sotoearl@gmail.com), OAuth client "Hasa Web Client" (origin hasa-two.vercel.app,
  redirect = Supabase callback). Supabase Google provider ON (2026-12-13). Redirect URLs: chainage-nu + hasa-two only (stranger-owned
  hasa.vercel.app removed). Privacy page `/privacy` added for Google's consent screen. Google app published "In production" 2026-12-13; button reaches Google account chooser (tested).
- Google gives `full_name` but not first/last name; `hasa_ensure_profile` fills full_name only. Check whether pages need first/last.

## 0008 hardening + change log (applied 2026-12-13 as `hasa_0006_hardening_audit`, Earl's go)
- File `supabase/migrations/0008_hasa_hardening_audit.sql` (renumbered in the repo; the DB migration name keeps 0006). Dry run
  `supabase/tests/0008_hardening_audit_dryrun.sql`: 24/0 on live, rolled back; 0003 quiz test re-run on top: 25/0.
- (1) `hasa_ensure_profile` no longer copies Chainage's admin role; new profiles are always 'student'.
- (2) `hasa_audit_log` (insert-only via SECURITY DEFINER triggers; admin reads all, a course's teachers read that course; nobody
  edits/deletes through the API). Logs role changes, teacher-request decisions, enrollment requests/decisions/section moves/removals,
  course settings (grading, joining, code, archive), co-teachers, quizzes (create/settings/delete), make-up grants, answer-key edits,
  and attempts closed by someone other than the student. Gradebook logging is in `0009_hasa_audit_gradebook.sql` (dry run 7/0): manual marks entered/changed/removed
  (student, "Term · Part", from → to, note) and `hasa_quizzes.component_id`. Applied 2026-12-13 16:33 PHT as
  `hasa_0009_audit_gradebook` (Earl's go; an earlier attempt timed out on the confirmation prompt and applied nothing). Verified live:
  trigger present, migration recorded, no TRUNCATE on hasa_grades, helper not callable by anon. Advisor: nothing new. No UI yet.
- (3) hasa_touch search_path fixed; anon has no Hasa table grants or helper EXECUTE (except `hasa_vault_capture_info`); trigger
  functions not callable via the API; TRUNCATE/REFERENCES/TRIGGER revoked from authenticated on Hasa tables.
- (4) Bug fix: non-admin teachers couldn't create a course (insert...returning failed RLS); `hasa_courses_select` now also allows owner_id = auth.uid().

## Make a lesson with AI (bring-your-own-AI) — 2026-12-13
- Direction and decisions: `PLAN-ai-lessons.md` (high school market added, college kept; daily review with holds + feedback; test period).
- Format spec `docs/hasa-lesson-format.md`; parser + prompt builder `lib/lessonFormat.ts`; tests `node scripts/test-lesson-format.ts`
  (46/0; scripts/*.ts excluded from tsconfig because they import with .ts extensions for plain Node).
- Page `/c/[id]/ai-lesson?week=…` ("Make with AI" button on each week): prompt → teacher's own AI → paste/.txt → check →
  preview (answer keys shown) → import into the week: lessons unpublished, questions `active=false`. Paste kept in sessionStorage.
  Import is client-side and not atomic: on an error midway it lists what was added (no automatic deletes).
- DB acceptance check (rolled back, as Earl's account, ME 322L): lesson with image placeholder + 2 inactive questions: 3/0.

## 0010 levels + daily review — APPLIED 2026-12-13 17:16 PHT as `hasa_0010_levels_reviews` (Earl's go)
- `supabase/migrations/0010_hasa_levels_reviews.sql`, dry run `supabase/tests/0010_levels_reviews_dryrun.sql`: 29/0 on live, rolled back.
- hasa_courses.level (college default; existing courses stay college) | jhs | shs. hasa_reviews (+ messages, runs). Hold: open flag with
  hold=true removes the question from hasa_quiz_start draws until hasa_review_decide resolves/dismisses (teacher reply alone doesn't lift it).
- Role `hasa_reviewer` (NOLOGIN, granted to postgres): the daily review task must `set local role hasa_reviewer` first; it can then only read
  Hasa content (not enrollments/profiles) and call the review functions. Reviewer check reads current_setting('role') because
  current_user is the owner inside SECURITY DEFINER functions.
- Verified after apply: tables + role exist, ME 322L level=college, quiz start skips held questions, hasa_reviewer can't insert flags
  directly or read enrollments, anon has no access. Advisor: only the intended review RPCs (checks inside). Two earlier apply attempts
  timed out on the confirmation prompt and applied nothing (verified). Next: review UI (admin page, teacher flags + replies), course level picker, DepEd preset,
  the scheduled review task.

## Review screens, levels, DepEd templates, daily review task — 2026-12-13
- Admin queue `/admin/reviews` (link on /admin): open flags, teacher replies first, resolve (lifts hold) / dismiss / reopen with a
  note, recent runs. Course tab **Reviews** (teachers) with reply (comment / I fixed it / I disagree) + count badge; "Review note" /
  "Held" pills in the Question bank; "N review notes" link in the lesson editor. Shared card `components/ReviewCard.tsx`, data `lib/reviews.ts`.
- Course **Level** picker in Sections & joining (college default). Make with AI defaults to the course level.
- Grading templates `lib/gradingPresets.ts` (Grading tab → Start from a template): college module style + DepEd DO 015 s.2026 groups
  (JHS 20/50/30, 20/60/20; SHS core, arts/sports, TechPro, field, research, work immersion). Examinations split ST1 30% / ST2 30% /
  term exam 40% as separate parts. Weights from several agreeing summaries; the official PDF (deped.gov.ph/wp-content/uploads/DO_s2026_015r.pdf)
  didn't load from the cloud machine — **check whether the weights have been verified against the order itself.** Transmutation not applied.
- Scheduled task **Hasa daily lesson review** (`trig_015oxfH4pc86VMBsxDXmbxdQ`), daily 1:35 AM Manila, push notification, runs without
  approval (auto). Prompt = `docs/daily-review.md` (keep in step). It was created with ALL connectors attached (incl. Supabase_NOLIMS,
  Vercel, Drive); the tool can't narrow them — Earl to remove unneeded ones in the task's settings. The prompt restricts it to the
  Supabase connector + `set local role hasa_reviewer` (verified via the connector: role reads Hasa content, profiles denied).
- First run will review all 28 existing ME 322L items (6 lessons, 22 draft questions).

## Lesson blocks
`heading` (level 2|3) | `text` (Markdown + `$math$`) | `equation` (LaTeX, display) | `image` (url, alt, caption) |
`callout` (note | tip | warning, Markdown) | `reveal` (label + Markdown, folded until the student taps it: Test Yourself answers) |
`divider` | `grading` (renders the course's grading scheme). Markdown is rendered without raw HTML. Types in `lib/types.ts`.

## Lesson practice + hidden answers (PR #1, merged 2026-12-14)
- Earl: quizzes should be reachable at the bottom of each lesson, and Test Yourself answers hidden until the student wants them.
  He chose: both a practice check and a link to graded quizzes; a new reveal block; delivered as a PR.
- `reveal` block (editor "+ Hidden answer"; AI format `> ANSWER 1: …` / `> SOLUTION:` / `> SAGOT:`; the AI prompt asks for it).
  Parser tests 54/0.
- End of every lesson (`components/LessonPractice.tsx`): "Check yourself" = the lesson's questions marked **Practice**
  (ungraded, answer + explanation after a try, nothing stored), then "Quiz on this lesson" = published quizzes whose range
  includes the lesson. Renders nothing until migration 0012 is applied (RPC errors are ignored).
- Migration `supabase/migrations/0012_hasa_lesson_practice.sql` — **APPLIED 2026-12-14 ~10:05 PHT as `hasa_0012_lesson_practice`
  (Earl: "do it yourself")**. Before applying: no open Chainage or Hasa quiz sessions (last Chainage start Nov 28); live dry run
  17/0, rolled back, nothing left. After: stored statement md5 = file md5; advisor shows only the 3 intended RPCs. `hasa_questions.practice`,
  `hasa_lesson_practice`, `hasa_practice_check`, `hasa_lesson_quizzes`, internal `hasa_can_read_lesson` (= lesson RLS rule).
  Held questions are left out of practice. Dry run `supabase/tests/0012_lesson_practice_dryrun.sql`: 17/0 on a local Postgres 16
  copy of 0001–0010 (stubbed auth/storage), also with 0011 before or after it. Live dry run 17/0 before applying.
- Question bank: "Practice" checkbox + pill, shown and saved only once the column exists. Warning when a question is both Practice and
  Active (students could learn a graded item). Decision for Earl: keep practice and graded questions separate, or allow overlap.
- ME 322L Week 1 answers: `scripts/me322l_week1_content.py` now writes reveal blocks; for the live lesson run
  `supabase/seed/me322l_week1_hidden_answers.sql` (callouts w1b101–w1b107 → "Show answer to 1…7", text unchanged) AFTER this
  branch is deployed (older code renders nothing for a reveal block). **Done 2026-12-14 ~10:10 PHT** (Earl's go): PR #1 squash-merged
  (c44ae95, production deploy green), then the SQL run: 22 blocks, 7 reveal, 0 callouts left; lesson text md5 unchanged.

## Decisions
- Same Supabase project as Chainage (Free plan allows 2 active projects; students keep their accounts).
- Client-rendered pages (no proxy/middleware) to keep the Next 16 surface small; RLS does all authorization.
- Fonts: Bricolage Grotesque (display) + Atkinson Hyperlegible (body), self-hosted via @fontsource (no Google Fonts at build).
- Colours: workshop orange `#d2602a` + clean teal `#1d7069` on warm paper.
- Destructive actions confirm first; courses are archived rather than deleted (delete needs the course code typed).
- Chainage's offline / reopen (leave) tracking rules must be carried into the Stage B quiz engine (Earl, Nov 2026).

## Gotchas
- The cloud build machine can't reach supabase.co; test against the deployed site (built-in browser).
- Supabase Auth → URL Configuration → Redirect URLs must include the live Hasa address + `/**`. Earl added `https://hasa.vercel.app/**` on 2026-12-12, but that name belongs to someone else: check it was replaced with the real address.
- Never touch Chainage tables or run DB changes while students are taking a Chainage quiz.
- Database writes go to Chainage production: show Earl the SQL and wait for "go" before applying.

## Next steps
1. Vercel project `hasa` (prj_iJMefnqDnVzNZpNn9pZ16RWdaFig, team outburshs-projects) deploys `main` automatically. Check sign-in with a Chainage account.
2. Stage B (rebuild): migration `0003` (question bank, quiz sessions, items, answers, leave/offline tracking, AI traps) —
   show SQL to Earl before applying; then the teacher question-bank UI and the student quiz runner. Model on Chainage's quiz engine
   (migrations `quiz_engine_*`, `quiz_seq_mode_*`, `quiz_leave_limit`, `quiz_offline_and_resume_tracking`).
3. Stage C: attendance, check-out QR, gradebook.
4. Later: co-teacher UI (add by email), custom domain.

## Known advisor warnings
- Fixed by 0008 (hasa_touch search_path, anon access to 0001 helpers). Remaining Hasa findings are RPCs the app calls on purpose.

## Stage C — Gradebook (branch `gradebook`, 2026-12-13)
- Full gradebook: quiz scores + manual marks → component → term → final grade. Earl: a **missed quiz is excused**
  (excluded from the component's quiz average, not counted 0).
- Migration `supabase/migrations/0007_hasa_gradebook.sql` (dry run `supabase/tests/0007_gradebook_dryrun.sql`). **Applied 2026-12-13 as `hasa_0007_gradebook` (Earl's go).** Dry run re-run against live: 6/6, rolled back. Security advisor:
  gradebook fn locked to `authenticated` (revoked PUBLIC/anon), no new findings. ME 322L scheme back-filled with term/component ids.
  1. Stable `id` on each grading term/component (optional+unique in `hasa_grading_ok`); back-fills the one existing course.
  2. `hasa_quizzes.component_id` — which component a quiz feeds (null = ungraded practice).
  3. `hasa_grades` (course,user,component_id,score 0..100) — teacher's manual/override marks; teacher-only RLS.
  4. `hasa_gradebook(course)` (SECURITY DEFINER, teacher-guarded): per active student per component → manual_score,
     quiz_avg (best finalized attempt per quiz, missed excused), effective (manual wins). Term/final composed on the client.
- **Still to build after the migration is approved+applied:** grading ids in the editor (`lib/grading.ts` ensureIds +
  `components/course/GradingTab.tsx`), a component picker on each quiz (`components/course/QuizzesTab.tsx`, writes component_id),
  client term/final math (`lib/grading.ts`), and the teacher **Gradebook** course tab (rows=students, cells=components by
  term, quiz cells read-only, manual cells editable, term+final columns, CSV). Then re-run the dry run against live (rolled back).

## Quizzes placed in the week list (branch `quiz-in-week`, 2026-12-14)
- Earl: "the quiz shows on every lesson, it should be shown as last lesson on the specific week where the teacher can also arrange
  where it is placed". The "Quiz on this lesson" block from PR #1 is removed (`hasa_lesson_quizzes` stays in the DB, unused).
- Migration `0013_hasa_quiz_placement.sql`: `hasa_quizzes.week_id` (auto = week of the later range lesson, via trigger
  `hasa_quizzes_place`; follows a range change unless a week is chosen in the same update; deleted week → auto again) and
  `position` (same numbers as lesson positions, a lesson wins ties; null = after all lessons, so it stays last). Dry run
  `supabase/tests/0013_quiz_placement_dryrun.sql` 11/0 locally (also with 0011 either order; 0012 tests still 17/0 on top).
  **APPLIED 2026-12-14 ~11:20 PHT as `hasa_0013_quiz_placement`** (Earl's go), additive only. The Supabase connector's approval
  card never reached Earl (4 timeouts on the live dry run / earlier versions with `drop trigger` and a backfill UPDATE), so the
  final file has no DROP and no row changes: existing quizzes keep week_id empty and the app's `quizWeek()` applies the same
  rule. Stored statement md5 = file md5; "Quiz 1" (ME 322L) → automatic Week 1. Live dry run not run (approval needed); local 11/0.
  **Gotcha:** statements the connector deems destructive (DROP, DELETE, UPDATE…) need an approval card Earl doesn't see in this
  surface: keep migrations additive, or have Earl run them in the SQL editor.
- App: `lib/weekItems.ts` (merge + renumber; a quiz moved to the end gets position null). Weeks & lessons tab shows quiz rows
  with ↑/↓ and Settings; student course page shows the quiz inside its week (quizzes in hidden weeks fall back to the top list);
  lesson Previous/Next step onto a placed quiz; Quizzes tab has "Show in week". Before 0013 is applied the app degrades to the
  old top "Quizzes" list (selects of week_id fail quietly).
- Preview sign-in (Earl, 2026-12-14: Google sign-in on the PR #2 preview landed him in Chainage). Cause: Supabase Redirect URLs list
  has only chainage-nu + hasa-two, so a preview return address falls back to the Site URL (Chainage); auth logs confirm (the
  10:21 PHT attempt resolved to chainage-nu; every hasa-two sign-in returned to hasa-two). Fix in code (`lib/site.ts`): on a
  *.vercel.app address other than hasa-two, the Google button is replaced by a note (use email/password), and reset/sign-up email
  links point to hasa-two. Dashboard fix for Earl: add `https://hasa-git-*-outburshs-projects.vercel.app/**` to Redirect URLs, then
  set NEXT_PUBLIC_GOOGLE_ON_PREVIEWS=1 for Vercel Preview to bring the Google button back on previews. Leave Site URL = Chainage.

## Review authors + UPPERCASE names (2026-12-14)
- Earl: "I want to know who gave the feedback". Review cards (`components/ReviewCard.tsx`, names loaded in `lib/reviews.ts`) now
  show "Flagged by …, <date>" and each reply's author by name ("Claude (Hasa daily review)" for the task, per Earl, "You (NAME)" for yourself). Names come
  from hasa_profiles under RLS: the admin sees everyone; a teacher who can't read the reviewer's profile still sees "Reviewer".
  At the time, the only flag (ME 322L Simpson tolerance) was raised by the daily review task, with no replies.
- Earl: "set the first name and last name of users in all uppercase format". Migration `0014_hasa_names_upper.sql` (additive):
  trigger `hasa_profiles_names_upper` trims + uppercases first_name, last_name and full_name on insert and on update of those
  columns (sign-up, Account page, Google profiles via hasa_ensure_profile, admin edits). Chainage's public.profiles untouched.
  Name inputs on /signup and /account show capitals as typed. Dry run 5/0 locally. Existing rows: `supabase/seed/names_upper_backfill.sql`
  run 2026-12-14 ~11:35 PHT at Earl's request ("diy"); it went through without an approval card. 15 of 17 profiles converted; 0 left.
- Review links (Earl: "when a question or lesson has a review it should have a link to that specific question or lesson"): cards
  say "Question in Week N · <lesson>: …" and link "Open this question" → `/c/<course>?tab=bank&q=<id>` (Question bank filters to
  that question's lesson, scrolls to it, outlines it) and "Open this lesson"/"Open its lesson" → the lesson editor.

## Google-only accounts (PR #5, 2026-12-14)
- Earl first chose an email-verification step (Brevo), then: "would it be simpler if we only use google accounts only?" → "yes".
  Reason it matters: Chainage's `auto_confirm_email()` confirmed every email sign-up with no proof of ownership, and Supabase links a
  later Google login to a confirmed account with the same email, so someone could register another person's email and share their
  account. Hasa and Chainage share auth, so only refusing ALL email sign-ups closes it (a "hasa"-marked check alone doesn't).
- Migration `0015_hasa_google_only.sql` (additive): the same trigger now refuses every new provider-'email' account
  (`email_signup_closed`) unless it carries the vault's live capture code (`vault_capture`, sha256-checked against hasa_vault_config;
  stripped from stored metadata). Google sign-ups are confirmed as before. Existing accounts untouched (0 unconfirmed on 2026-12-14).
  Side effects: Chainage email sign-ups stop; dashboard "Add user"/"Invite" is refused too (undo body is in the file). Dry run 8/0
  (the old trigger fails 7 of 8).
- App: /signup shows only Continue with Google (email form only on a browser opened from the vault capture link: "Create test
  account"); /login has Google first and "Sign in with email and password (older accounts)" folded below (open on previews, where
  Google is off). Guide updated. On 2026-12-14: 17 accounts; admin on Google; 16 students: 6 Google, 10 password-only (9 of them
  Gmail, so Continue with Google opens the same account), 1 non-Gmail.
- Apply 0015 only after this branch is live (the old sign-up page would show the raw "Database error saving new user").
- Also on this branch: 0011 dry run fixed (37/0 on top of 0012–0014) and the Test Yourself "Show answer" rule in docs/daily-review.md
  (the scheduled task's own prompt still needs the same edit: blocked without Earl's explicit OK).

## Sign-in page panel (2026-12-14)
- Earl: "the signin page is too blank, lets have something aside from sign in feature". `components/AuthShell.tsx` wraps /login,
  /signup and /forgot: the form card beside a dark banig-pattern Hasa panel (white logo, "“Hasa” means to sharpen", "Sharpen a little
  every week.", three points: join with a code, lessons week by week with Show answer, fair quizzes; link to the guide). Phone: card
  first, panel below. Styles `.auth-*` in globals.css.
- 0015 (Google-only) was applied 2026-12-14 ~14:30 PHT after PR #5 went live (stored md5 = file md5; 0 unconfirmed accounts).
- Landing page (Earl: "are the landing pages correctly sized? it looks cut"): the big headline pushed the feature cards below the
  fold and the right half was empty. Hero is now two columns: text (smaller headline) + a static week preview (lesson list, Quiz row,
  a Show answer box) on the banig panel; feature texts updated (Google sign-in, Show answer, fair quizzes). Measured: cards end at
  666 px (fit at 1536×700, Earl's window with Windows scaling; 16 px over at 1366×650). Phone: one column.
- Page transitions (Earl: "the whole page does not change but its like were moving only from one part of the page"): `app/template.tsx`
  wraps each page in `.page-enter` (fade + 10 px rise, 0.28 s); the header lives in layout.tsx and stays put. Off under
  prefers-reduced-motion. Checked: landing → Sign in makes 0 full page loads and keeps the same header element.

## Course covers (2026-12-14)
- Earl: "something like pictures for courses like in coursera". Migration `0016_hasa_course_cover.sql` (additive): `hasa_courses.cover_url`
  (only hasa-media public URLs on this project). Teachers upload in Sections & joining → Course picture (to hasa-media/<course>/cover/,
  shrunk to 1600 px first). `components/CourseCover.tsx` shows it on dashboard course cards (2.1:1) and as the course-page banner (4.2:1);
  without a picture: a banig-pattern cover in one of 6 colours picked from the course code, with the code on it.
- `lib/image.ts` shrinkImage(): JPEG/PNG/WebP over 1600 px or 1.5 MB are re-encoded as JPEG in the browser; also used by the lesson
  editor's image upload, so phone photos no longer hit the 5 MB limit.
- 0016 applied to production 2026-12-14 (after Earl's "add the course picture field"); md5 of the applied statement matches the file.

## Lesson sidebar (2026-12-14)
- Earl: "i need a sidebar when im already on the lesson to show the list of lessons". `app/c/[id]/lesson/layout.tsx` loads the course
  outline once (weeks → lessons and placed quizzes, same order as the course page via `lib/weekItems`) and keeps it while moving between
  lessons, so the list doesn't reload or lose its scroll. `components/LessonSidebar.tsx` draws it: sticky on desktop, a drawer on phones
  (≤900 px, "☰ Lessons" button, closes on tap/Escape/scrim). The lesson page now takes prev/next from the same outline (`neighbours()`).
- Ticks and "x of y lessons opened" are per browser only (localStorage `hasa.opened.<uid>.<course>`), not a grade or a record.
- `.page-enter` (app/template.tsx) now uses fill-mode `backwards`: with `both`, the finished animation kept a transform and trapped the
  fixed-position drawer inside the page.
- Lesson loading shows a skeleton; the end of a lesson shows Previous/Next cards (or "All caught up → Back to the course").

## Sign-in redesign (2026-12-14)
- Earl: "i dont like how the sign in page looks". `components/AuthShell.tsx` is now one rounded card: form left (Hasa mark, "Welcome back",
  a large Continue with Google button, older-login link), and on screens over 820 px a light teal panel right showing a sample week
  outline with ticks and a Show answer card (decorative, aria-hidden). The dark plaid panel is gone. Phones show only the form.

## Written questions, checked overnight (2026-12-14)
- Earl: "is it possible to include auto checking feature through AI included on our daily check every 135am?" → "checking and having
  results by the next day is already a good way to automate". Design: the 1:35 AM review SUGGESTS a score and reason; the teacher
  confirms (or changes) it; only confirmed scores count and reach the student.
- Migration `0017_hasa_written_questions.sql` REQUIRES 0011 first (it re-creates 0011's quiz functions with written items). Neither is
  applied yet; both contain DROP CONSTRAINT/POLICY lines, so run them in the Supabase SQL editor: 0011, then 0017. Dry run:
  `supabase/tests/0017_written_dryrun.sql` (37/0 on top of 0011; 0011, 0012, 0013 tests still pass).
- Question kind `written`: correct = {model, rubric}; no practice; answers up to 4000 chars; no AI-trap note. On finish each written
  item scores 0 and gets a `hasa_written_marks` row (blank/late → confirmed 0 at once). `hasa_quiz_sessions.written_pending` counts
  what's unconfirmed; `hasa_written_confirm` re-adds the attempt score (`hasa_written_recount`) and logs `written_marked`.
- Reviewer (role hasa_reviewer): `hasa_review_written_pending()` (no student names) and `hasa_review_written_suggest()` (status
  waiting → suggested only). It can't confirm, update the table or touch scores. Steps W1–W4 in docs/daily-review.md; the scheduled
  task's prompt must be updated to match (needs Earl's OK: "update the Hasa daily review task").
- App: question editor offers "Written answer" once 0017 is in (detected via the hasa_written_queue RPC). `components/WrittenMarks.tsx`
  = "Written answers to confirm" on the Quizzes tab (only when something waits) and on each quiz's results page; Accept / Confirm
  score / Accept all (with a confirm dialog). Students see "Being checked" and the note/feedback after confirmation.
- Gradebook unchanged: it uses the attempt score, so unconfirmed written items count as 0 until confirmed.
- Not done yet: written questions in the "Import from AI" lesson format (lib/lessonFormat.ts) — add `=== QUESTION: written ===` later.
