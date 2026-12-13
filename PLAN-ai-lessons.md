# Plan: high school teachers + AI-made lessons (decided with Earl, 2026-12-13)

## Direction
- Target market widens to **Philippine high school teachers** (Junior and Senior High). **College/University stays**: Earl's own
  courses (ME 322L) keep working exactly as they are. Existing courses are not changed (forward-only).
- Each course gets a **level**: College/University (default for existing courses), Junior High, Senior High.
  The level picks the grading preset; teachers can still adjust it.
  - College/University: module style (Prelim / Midterm / End-term), as now.
  - Junior/Senior High: **DepEd Order 15, s. 2026** on the **three-term calendar** (DepEd Order 9, s. 2026): Term 1–3, each with
    Written/Oral Works, Product/Performance Tasks and Examinations at the subject's official weights; final grade = average of the
    three terms. Weights per subject must be checked against the order itself before the preset ships (not from secondary sites).
- Lesson plans: DepEd Order 16, s. 2026 (ILAW Lesson Planning Framework) — check whether the prompt should follow it.

## Bring-your-own-AI lessons (no AI cost to Hasa)
1. Teacher clicks **Make a lesson with AI** in a week, fills subject, grade/level, topic, language, number of questions.
2. Hasa builds a **prompt** that contains the Hasa Lesson Format rules. Teacher copies it into ChatGPT / Gemini / Claude together
   with their material (module, lesson plan, notes).
3. Teacher pastes the AI's answer into Hasa (or uploads .txt). Hasa **checks** it, lists problems with line numbers and how to fix
   them, shows a **preview**, then **imports**: lessons as unpublished drafts, questions switched off. Teacher reviews and publishes.
- Format and parser: `lib/lessonFormat.ts` (spec in `docs/hasa-lesson-format.md`). Forgiving: tolerates code fences, bold markers,
  small header variations; strict only where meaning would be lost (no correct answer, numeric answer not a number).
- Pictures: `[IMAGE: …]` becomes an empty image block (students see nothing until the teacher uploads the picture).

## Daily review (quality control at low cost)
- A scheduled Claude task runs once a day and reviews lessons/questions created or changed since the last run (Earl's plan
  usage, not per-lesson API billing). Checks: answer keys and worked numbers first; questions the lesson doesn't teach;
  content unsuitable for minors; long verbatim copying; import problems.
- It **never edits content**. It only writes review flags through a dedicated function.
- **Flagged answer keys are put on hold** (Earl, 2026-12-13): a held question is not drawn into quizzes until the teacher
  resolves the flag.
- **Feedback** (Earl): each flag has a thread; the teacher can reply ("fixed" / "this is correct because…"), the reviewer
  (admin) can reply, and a flag ends as resolved or dismissed. Everything goes into the change log.
- Earl sees a daily summary and an admin review page; teachers see flags on their lessons and questions.
- **Test period first** (Earl): run with a small group before opening to all teachers.

## Privacy / terms (before inviting high schools)
- Students are mostly minors: privacy notice update, collect only what's needed, consider school/parent consent.
- Upload screen and terms: Hasa reviews uploaded lessons for accuracy and suitability; teachers only upload material they may use.

## Build order
1. Lesson format + parser + prompt builder (no DB change).
2. Import screen (uses existing lesson/question tables).
3. DB script 0010: course level, review flags + feedback, hold on flagged questions, reviewer-only write path. Dry run; Earl's go.
4. Review UI (admin page, teacher flags + replies), DepEd preset, scheduled review task.
5. Test period with a few teachers.
