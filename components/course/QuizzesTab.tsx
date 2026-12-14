"use client";

import WrittenMarks from "@/components/WrittenMarks";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import { loadOrderedLessons, lessonLabel } from "@/lib/lessons";
import { confirmDialog } from "@/lib/dialog";
import type { Course, OrderedLesson, Quiz, Week } from "@/lib/types";

type Form = {
  id?: string;
  title: string;
  instructions: string;
  start_lesson_id: string;
  end_lesson_id: string;
  term: string;
  component_id: string;
  item_count: string;
  item_seconds: string;
  time_limit_minutes: string;
  max_attempts: string;
  max_leaves: string;
  trap_enabled: boolean;
  opens_at: string;
  closes_at: string;
  /** "auto" = the week of the last lesson (set by the database); otherwise a week id */
  week_id: string;
  /** only send week_id when the teacher touched the picker, so a range change can still move an automatic quiz */
  week_changed: boolean;
};

// <input type="datetime-local"> works in local time without a zone.
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

const toForm = (q: Quiz): Form => ({
  id: q.id,
  title: q.title,
  instructions: q.instructions ?? "",
  start_lesson_id: q.start_lesson_id,
  end_lesson_id: q.end_lesson_id,
  term: q.term ?? "",
  component_id: q.component_id ?? "",
  item_count: String(q.item_count),
  item_seconds: String(q.item_seconds),
  time_limit_minutes: q.time_limit_minutes ? String(q.time_limit_minutes) : "",
  max_attempts: String(q.max_attempts),
  max_leaves: String(q.max_leaves),
  trap_enabled: q.trap_enabled,
  opens_at: toLocalInput(q.opens_at),
  closes_at: toLocalInput(q.closes_at),
  week_id: q.week_id ?? "auto",
  week_changed: false,
});

function rangeOf(lessons: OrderedLesson[], a: string, b: string): OrderedLesson[] {
  const i = lessons.findIndex((l) => l.id === a);
  const j = lessons.findIndex((l) => l.id === b);
  if (i < 0 || j < 0) return [];
  return lessons.slice(Math.min(i, j), Math.max(i, j) + 1);
}

function formProblem(f: Form): string | null {
  if (!f.title.trim()) return "Give the quiz a title.";
  if (!f.start_lesson_id || !f.end_lesson_id) return "Choose the first and last lesson the quiz covers.";
  const n = (v: string) => Number(v);
  if (!(n(f.item_count) >= 1 && n(f.item_count) <= 100)) return "Number of items must be 1–100.";
  if (!(n(f.item_seconds) >= 10 && n(f.item_seconds) <= 1800)) return "Seconds per item must be 10–1800.";
  if (f.time_limit_minutes && !(n(f.time_limit_minutes) >= 1 && n(f.time_limit_minutes) <= 300)) return "Overall time limit must be 1–300 minutes, or empty.";
  if (!(n(f.max_attempts) >= 1 && n(f.max_attempts) <= 10)) return "Attempts must be 1–10.";
  if (!(n(f.max_leaves) >= 0 && n(f.max_leaves) <= 50)) return "Leave limit must be 0–50.";
  if (f.opens_at && f.closes_at && new Date(f.closes_at) <= new Date(f.opens_at)) return "The closing time must be after the opening time.";
  return null;
}

export default function QuizzesTab({ course }: { course: Course }) {
  const [lessons, setLessons] = useState<OrderedLesson[]>([]);
  const [weeks, setWeeks] = useState<Pick<Week, "id" | "number" | "title">[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [activeByLesson, setActiveByLesson] = useState<Map<string, number>>(new Map());
  const [sessionsByQuiz, setSessionsByQuiz] = useState<Map<string, number>>(new Map());
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const schemeTerms = course.grading?.terms ?? [];
  const terms = schemeTerms.map((t) => t.name);
  // components of the term currently chosen in the form (for the "feeds" picker)
  const formComponents = (name: string) => schemeTerms.find((t) => t.name === name)?.components.filter((c) => c.id) ?? [];

  const load = useCallback(async () => {
    const sb = supabase();
    const [{ lessons: ls, error: e1 }, qz, qs, wk] = await Promise.all([
      loadOrderedLessons(course.id),
      sb.from("hasa_quizzes").select("*").eq("course_id", course.id).order("created_at"),
      sb.from("hasa_questions").select("lesson_id").eq("course_id", course.id).eq("active", true),
      sb.from("hasa_weeks").select("id, number, title").eq("course_id", course.id).order("number"),
    ]);
    setWeeks((wk.data ?? []) as Pick<Week, "id" | "number" | "title">[]);
    const err = e1 || qz.error || qs.error;
    setError(err ? friendlyError(err) : null);
    setLessons(ls);
    const list = (qz.data ?? []) as Quiz[];
    setQuizzes(list);
    const m = new Map<string, number>();
    for (const r of (qs.data ?? []) as { lesson_id: string | null }[]) if (r.lesson_id) m.set(r.lesson_id, (m.get(r.lesson_id) ?? 0) + 1);
    setActiveByLesson(m);
    if (list.length) {
      const s = await sb.from("hasa_quiz_sessions").select("quiz_id").in("quiz_id", list.map((x) => x.id));
      const c = new Map<string, number>();
      for (const r of (s.data ?? []) as { quiz_id: string }[]) c.set(r.quiz_id, (c.get(r.quiz_id) ?? 0) + 1);
      setSessionsByQuiz(c);
    }
    setLoading(false);
  }, [course.id]);

  useEffect(() => {
    load();
  }, [load]);

  const formRange = useMemo(() => (form ? rangeOf(lessons, form.start_lesson_id, form.end_lesson_id) : []), [form, lessons]);
  const formAvailable = formRange.reduce((a, l) => a + (activeByLesson.get(l.id) ?? 0), 0);

  function newForm() {
    setForm({
      title: `Quiz ${quizzes.length + 1}`,
      instructions: "",
      start_lesson_id: lessons[0]?.id ?? "",
      end_lesson_id: lessons[lessons.length - 1]?.id ?? "",
      term: terms[0] ?? "",
      component_id: "",
      item_count: "10",
      item_seconds: "90",
      time_limit_minutes: "",
      max_attempts: "1",
      max_leaves: "3",
      trap_enabled: true,
      opens_at: "",
      closes_at: "",
      week_id: "auto",
      week_changed: false,
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    const p = formProblem(form);
    if (p) return setError(p);
    setBusy(true);
    const row = {
      title: form.title.trim(),
      instructions: form.instructions.trim() || null,
      start_lesson_id: form.start_lesson_id,
      end_lesson_id: form.end_lesson_id,
      term: form.term || null,
      component_id: form.component_id || null,
      item_count: Number(form.item_count),
      item_seconds: Number(form.item_seconds),
      time_limit_minutes: form.time_limit_minutes ? Number(form.time_limit_minutes) : null,
      max_attempts: Number(form.max_attempts),
      max_leaves: Number(form.max_leaves),
      trap_enabled: form.trap_enabled,
      opens_at: fromLocalInput(form.opens_at),
      closes_at: fromLocalInput(form.closes_at),
      // a newly chosen week puts the quiz at the end of that week; "auto" hands it back to the database (week of the last lesson)
      ...(form.week_changed ? { week_id: form.week_id === "auto" ? null : form.week_id, position: null } : {}),
    };
    const sb = supabase();
    const res = form.id ? await sb.from("hasa_quizzes").update(row).eq("id", form.id) : await sb.from("hasa_quizzes").insert({ ...row, course_id: course.id });
    setBusy(false);
    if (res.error) return setError(friendlyError(res.error));
    setError(null);
    setForm(null);
    await load();
  }

  async function setFlag(q: Quiz, patch: Partial<Pick<Quiz, "published" | "review_released">>) {
    const { error: err } = await supabase().from("hasa_quizzes").update(patch).eq("id", q.id);
    if (err) return setError(friendlyError(err));
    await load();
  }

  async function remove(q: Quiz) {
    const n = sessionsByQuiz.get(q.id) ?? 0;
    const msg = n
      ? `Delete "${q.title}" and its ${n} attempt(s)? Students' scores for it are removed too. This can't be undone. (Unpublishing hides it instead.)`
      : `Delete "${q.title}"?`;
    if (!(await confirmDialog(msg, { danger: n > 0, confirmLabel: "Delete quiz" }))) return;
    const { error: err } = await supabase().from("hasa_quizzes").delete().eq("id", q.id);
    if (err) return setError(friendlyError(err));
    await load();
  }

  if (loading) return <p className="center-note">Loading quizzes…</p>;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const lessonTitle = (id: string) => {
    const l = lessons.find((x) => x.id === id);
    return l ? lessonLabel(l) : "(deleted lesson)";
  };

  return (
    <div>
      {error && <div className="notice bad">{error}</div>}
      <WrittenMarks courseId={course.id} hideWhenEmpty />
      <div className="spread" style={{ marginBottom: "1rem" }}>
        <p className="muted small" style={{ margin: 0 }}>
          A quiz covers a <strong>range of lessons</strong>, from any lesson to any later lesson, even across weeks. Items are drawn at random from the active questions in that range.
        </p>
        {!form && (
          <button className="btn btn-small" onClick={newForm} disabled={!lessons.length}>
            + New quiz
          </button>
        )}
      </div>

      {form && (
        <form className="card" onSubmit={save} style={{ borderColor: "var(--accent)", marginBottom: "1rem" }}>
          <h3>{form.id ? "Edit quiz" : "New quiz"}</h3>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <div className="field" style={{ flex: "2 1 240px" }}>
              <label>Title</label>
              <input type="text" value={form.title} onChange={(e) => set("title", e.target.value)} />
            </div>
            <div className="field" style={{ flex: "1 1 160px" }}>
              <label>Term</label>
              <select value={form.term} onChange={(e) => setForm((f) => (f ? { ...f, term: e.target.value, component_id: "" } : f))}>
                <option value="">None</option>
                {terms.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: "1 1 200px" }}>
              <label>Counts toward</label>
              <select value={form.component_id} onChange={(e) => set("component_id", e.target.value)} disabled={!form.term}>
                <option value="">Not graded (practice)</option>
                {formComponents(form.term).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="muted small" style={{ marginTop: "-0.25rem" }}>
            &ldquo;Counts toward&rdquo; is the grading part a student&apos;s score on this quiz feeds (e.g. Weekly assessment). Leave it on
            &ldquo;Not graded&rdquo; for practice quizzes that shouldn&apos;t affect grades.
          </p>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <div className="field" style={{ flex: "1 1 260px" }}>
              <label>From lesson</label>
              <select value={form.start_lesson_id} onChange={(e) => set("start_lesson_id", e.target.value)}>
                {lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {lessonLabel(l)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: "1 1 260px" }}>
              <label>To lesson (the end topic)</label>
              <select value={form.end_lesson_id} onChange={(e) => set("end_lesson_id", e.target.value)}>
                {lessons.map((l) => (
                  <option key={l.id} value={l.id}>
                    {lessonLabel(l)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="notice info small">
            Covers <strong>{formRange.length}</strong> lesson{formRange.length === 1 ? "" : "s"} with <strong>{formAvailable}</strong> active question{formAvailable === 1 ? "" : "s"}.
            {formAvailable < Number(form.item_count) && formAvailable > 0 && ` Students will get ${formAvailable} items, since that's all the range has.`}
            {formAvailable === 0 && " Add or activate questions for these lessons in the Question bank before students start."}
            {formRange.length > 0 && (
              <ul style={{ margin: ".4rem 0 0", paddingLeft: "1.2rem" }}>
                {formRange.map((l) => (
                  <li key={l.id}>
                    {lessonLabel(l)} <span className="muted">({activeByLesson.get(l.id) ?? 0})</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="field" style={{ maxWidth: 420 }}>
            <label>Show in week</label>
            <select value={form.week_id} onChange={(e) => setForm((f) => (f ? { ...f, week_id: e.target.value, week_changed: true } : f))}>
              <option value="auto">The week of its last lesson (automatic)</option>
              {weeks.map((w) => (
                <option key={w.id} value={w.id}>
                  Week {w.number}
                  {w.title ? ` · ${w.title}` : ""}
                </option>
              ))}
            </select>
            <div className="hint">
              Students find the quiz in this week&apos;s list, after its lessons. Move it up or down among the lessons in Weeks &amp; lessons. Changing the lessons it covers moves it to the week of the new last lesson, unless you also pick a week here.
            </div>
          </div>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <div className="field" style={{ width: 120 }}>
              <label>Items</label>
              <input type="number" min={1} max={100} value={form.item_count} onChange={(e) => set("item_count", e.target.value)} />
            </div>
            <div className="field" style={{ width: 150 }}>
              <label>Seconds per item</label>
              <input type="number" min={10} max={1800} value={form.item_seconds} onChange={(e) => set("item_seconds", e.target.value)} />
            </div>
            <div className="field" style={{ width: 170 }}>
              <label>Overall limit (min)</label>
              <input type="number" min={1} max={300} value={form.time_limit_minutes} placeholder="none" onChange={(e) => set("time_limit_minutes", e.target.value)} />
            </div>
            <div className="field" style={{ width: 110 }}>
              <label>Attempts</label>
              <input type="number" min={1} max={10} value={form.max_attempts} onChange={(e) => set("max_attempts", e.target.value)} />
            </div>
            <div className="field" style={{ width: 130 }}>
              <label>Leave limit</label>
              <input type="number" min={0} max={50} value={form.max_leaves} onChange={(e) => set("max_leaves", e.target.value)} />
            </div>
          </div>
          <div className="row" style={{ alignItems: "flex-start" }}>
            <div className="field" style={{ flex: "1 1 220px" }}>
              <label>Opens (optional)</label>
              <input type="datetime-local" value={form.opens_at} onChange={(e) => set("opens_at", e.target.value)} />
            </div>
            <div className="field" style={{ flex: "1 1 220px" }}>
              <label>Closes (optional)</label>
              <input type="datetime-local" value={form.closes_at} onChange={(e) => set("closes_at", e.target.value)} />
            </div>
          </div>
          <label className="checkbox field">
            <input type="checkbox" checked={form.trap_enabled} onChange={(e) => set("trap_enabled", e.target.checked)} /> AI-trap text (hidden instructions that catch answers copied from an AI)
          </label>
          <div className="field">
            <label>Instructions for students (optional)</label>
            <input type="text" value={form.instructions} onChange={(e) => set("instructions", e.target.value)} placeholder="e.g. Use your calculator. Show solutions on paper." />
          </div>
          <p className="hint">
            One item at a time, no going back. Each item has its own timer, kept by the server. Switching tabs or apps, going offline, or reopening the quiz counts as a leave. Going over the
            leave limit ends the attempt.
          </p>
          <div className="row">
            <button className="btn btn-accent btn-small" disabled={busy}>
              {busy ? "Saving…" : "Save quiz"}
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {!quizzes.length && !form && <p className="muted">No quizzes yet.</p>}
      {quizzes.map((q) => {
        const range = rangeOf(lessons, q.start_lesson_id, q.end_lesson_id);
        const avail = range.reduce((a, l) => a + (activeByLesson.get(l.id) ?? 0), 0);
        const n = sessionsByQuiz.get(q.id) ?? 0;
        return (
          <section key={q.id} className="card" style={{ marginBottom: ".8rem" }}>
            <div className="spread">
              <div>
                <h3 style={{ margin: 0 }}>{q.title}</h3>
                <div className="small muted">
                  {lessonTitle(q.start_lesson_id)} → {lessonTitle(q.end_lesson_id)}
                  {q.week_id && weeks.some((w) => w.id === q.week_id) && ` · shown in Week ${weeks.find((w) => w.id === q.week_id)!.number}`}
                </div>
              </div>
              <div className="row">
                {q.term && <span className="pill">{q.term}</span>}
                <span className={`pill ${q.published ? "on" : ""}`}>{q.published ? "Published" : "Draft"}</span>
              </div>
            </div>
            <p className="small" style={{ margin: ".5rem 0" }}>
              {Math.min(q.item_count, avail)} of {q.item_count} items available ({avail} active questions in {range.length} lessons) · {q.item_seconds}s per item
              {q.time_limit_minutes ? ` · ${q.time_limit_minutes} min overall` : ""} · {q.max_attempts} attempt{q.max_attempts === 1 ? "" : "s"} · leave limit {q.max_leaves}
              {q.trap_enabled ? " · AI traps on" : ""}
              {q.opens_at ? ` · opens ${new Date(q.opens_at).toLocaleString()}` : ""}
              {q.closes_at ? ` · closes ${new Date(q.closes_at).toLocaleString()}` : ""}
            </p>
            {avail === 0 && <div className="notice bad small">No active questions in this range yet, so students can't start it.</div>}
            <div className="row">
              <Link className="btn btn-small" href={`/c/${course.id}/quizzes/${q.id}`}>
                Results ({n})
              </Link>
              <button className="btn btn-ghost btn-small" onClick={() => setFlag(q, { published: !q.published })}>
                {q.published ? "Unpublish" : "Publish"}
              </button>
              <button className="btn btn-ghost btn-small" onClick={() => setFlag(q, { review_released: !q.review_released })}>
                {q.review_released ? "Hide review" : "Release review"}
              </button>
              <button className="btn btn-ghost btn-small" onClick={() => setForm(toForm(q))}>
                Edit
              </button>
              <button className="btn btn-danger btn-small" onClick={() => remove(q)}>
                Delete
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
