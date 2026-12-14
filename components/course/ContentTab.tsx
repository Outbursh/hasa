"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase, friendlyError } from "@/lib/supabase";
import type { Course, Lesson, Quiz, Week } from "@/lib/types";
import { confirmDialog } from "@/lib/dialog";
import { quizWeek, renumber, weekItems, type WeekItem } from "@/lib/weekItems";

type LessonLite = Pick<Lesson, "id" | "week_id" | "title" | "position" | "published" | "updated_at">;
type QuizLite = Pick<Quiz, "id" | "week_id" | "title" | "position" | "published" | "created_at" | "start_lesson_id" | "end_lesson_id">;

function WeekEditor({ week, onSaved, onCancel }: { week: Week; onSaved: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState(week.title);
  const [summary, setSummary] = useState(week.summary ?? "");
  const [number, setNumber] = useState(String(week.number));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(number);
    if (!Number.isInteger(n) || n < 0 || n > 60) return setError("Week number must be a whole number from 0 to 60.");
    setBusy(true);
    const { error: err } = await supabase()
      .from("hasa_weeks")
      .update({ title: title.trim(), summary: summary.trim() || null, number: n })
      .eq("id", week.id);
    setBusy(false);
    if (err) return setError(friendlyError(err));
    onSaved();
  }

  return (
    <form onSubmit={save} style={{ padding: ".9rem 1.1rem", borderBottom: "1px solid var(--line)" }}>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="field" style={{ width: 90 }}>
          <label>Week</label>
          <input type="number" min={0} max={60} value={number} onChange={(e) => setNumber(e.target.value)} />
        </div>
        <div className="field" style={{ flex: "1 1 240px" }}>
          <label>Title</label>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Measurement of horizontal distances" />
        </div>
      </div>
      <div className="field">
        <label>Summary (optional)</label>
        <input type="text" value={summary} onChange={(e) => setSummary(e.target.value)} />
      </div>
      {error && <div className="notice bad">{error}</div>}
      <div className="row">
        <button className="btn btn-small" disabled={busy}>
          Save week
        </button>
        <button type="button" className="btn btn-ghost btn-small" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function ContentTab({ course }: { course: Course }) {
  const router = useRouter();
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [lessons, setLessons] = useState<LessonLite[]>([]);
  const [quizzes, setQuizzes] = useState<QuizLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingWeek, setEditingWeek] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const sb = supabase();
    const [w, l, q] = await Promise.all([
      sb.from("hasa_weeks").select("*").eq("course_id", course.id).order("number"),
      sb.from("hasa_lessons").select("id, week_id, title, position, published, updated_at").eq("course_id", course.id).order("position"),
      sb.from("hasa_quizzes").select("id, week_id, title, position, published, created_at, start_lesson_id, end_lesson_id").eq("course_id", course.id),
    ]);
    const err = w.error || l.error;
    setError(err ? friendlyError(err) : null);
    const ws = (w.data ?? []) as Week[];
    const ls = (l.data ?? []) as LessonLite[];
    setWeeks(ws);
    setLessons(ls);
    // before migration 0013 there is no week_id: quizzes simply don't show here. An empty week = the automatic week.
    setQuizzes(q.error ? [] : ((q.data ?? []) as QuizLite[]).map((x) => ({ ...x, week_id: quizWeek(x, ls, ws) })));
    setLoading(false);
  }, [course.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function run(fn: () => PromiseLike<{ error: unknown }>) {
    if (busy) return false;
    setBusy(true);
    const { error: err } = await fn();
    setBusy(false);
    if (err) {
      setError(friendlyError(err));
      return false;
    }
    setError(null);
    await load();
    return true;
  }

  async function addWeek() {
    const next = weeks.length ? Math.max(...weeks.map((w) => w.number)) + 1 : 1;
    if (next > 60) return setError("A course can have up to 60 weeks.");
    if (busy) return;
    setBusy(true);
    const { data, error: err } = await supabase()
      .from("hasa_weeks")
      .insert({ course_id: course.id, number: next, title: "" })
      .select("id")
      .single();
    setBusy(false);
    if (err) return setError(friendlyError(err));
    await load();
    setEditingWeek(data!.id);
  }

  async function addLesson(week: Week) {
    if (busy) return;
    // after every lesson and every quiz that has a set place (a quiz without one stays last)
    const used = [
      ...lessons.filter((l) => l.week_id === week.id).map((l) => l.position),
      ...quizzes.filter((q) => q.week_id === week.id && q.position != null).map((q) => q.position as number),
    ];
    const position = used.length ? Math.max(...used) + 1 : 0;
    setBusy(true);
    const { data, error: err } = await supabase()
      .from("hasa_lessons")
      .insert({ week_id: week.id, course_id: course.id, position, title: "Untitled lesson", blocks: [] })
      .select("id")
      .single();
    setBusy(false);
    if (err) return setError(friendlyError(err));
    router.push(`/c/${course.id}/edit/${data!.id}`);
  }

  const itemsOf = (week: Week) =>
    weekItems(
      lessons.filter((l) => l.week_id === week.id),
      quizzes.filter((q) => q.week_id === week.id),
    );

  /** Move a lesson or quiz one place up or down in its week, then renumber the whole week so duplicates can't stick. */
  async function moveItem(week: Week, idx: number, dir: -1 | 1) {
    const order: WeekItem<LessonLite, QuizLite>[] = [...itemsOf(week)];
    const a = order[idx];
    const b = order[idx + dir];
    if (!a || !b) return;
    order[idx] = b;
    order[idx + dir] = a;
    await run(async () => {
      const sb = supabase();
      for (const x of renumber(order)) {
        if (x.item.position === x.position) continue;
        const { error: err } =
          x.kind === "lesson"
            ? await sb.from("hasa_lessons").update({ position: x.position }).eq("id", (x.item as LessonLite).id)
            : await sb.from("hasa_quizzes").update({ position: x.position }).eq("id", (x.item as QuizLite).id);
        if (err) return { error: err };
      }
      return { error: null };
    });
  }

  async function deleteWeek(w: Week) {
    const count = lessons.filter((l) => l.week_id === w.id).length;
    const msg = count
      ? `Delete Week ${w.number} and its ${count} lesson(s)? This can't be undone. (Hiding the week keeps it but removes it from students' view.)`
      : `Delete Week ${w.number}?`;
    if (!(await confirmDialog(msg, { danger: count > 0, confirmLabel: "Delete week" }))) return;
    await run(() => supabase().from("hasa_weeks").delete().eq("id", w.id));
  }

  async function deleteLesson(l: LessonLite) {
    if (!(await confirmDialog(`Delete the lesson "${l.title}"? This can't be undone. (Unpublishing keeps it but removes it from students' view.)`, { danger: true, confirmLabel: "Delete lesson" }))) return;
    await run(() => supabase().from("hasa_lessons").delete().eq("id", l.id));
  }

  if (loading) return <p className="center-note">Loading weeks…</p>;

  return (
    <div>
      {error && <div className="notice bad">{error}</div>}
      <div className="spread" style={{ marginBottom: "1rem" }}>
        <p className="muted small" style={{ margin: 0 }}>
          Students see a lesson only when both the lesson and its week are shown.
        </p>
        <button className="btn btn-small" onClick={addWeek} disabled={busy}>
          + Add week
        </button>
      </div>
      {!weeks.length && <p className="muted">No weeks yet. Add Week 1 to start writing lessons.</p>}
      {weeks.map((w) => {
        const items = itemsOf(w);
        return (
          <section key={w.id} className="week">
            {editingWeek === w.id ? (
              <WeekEditor
                week={w}
                onCancel={() => setEditingWeek(null)}
                onSaved={async () => {
                  setEditingWeek(null);
                  await load();
                }}
              />
            ) : (
              <div className="week-head">
                <div>
                  <div className="week-num">Week {w.number}</div>
                  <h3 style={{ margin: 0 }}>{w.title || <span className="muted">Untitled week</span>}</h3>
                  {w.summary && <p className="small muted" style={{ margin: ".2rem 0 0" }}>{w.summary}</p>}
                </div>
                <div className="row">
                  <span className={`pill ${w.published ? "on" : ""}`}>{w.published ? "Shown" : "Hidden"}</span>
                  <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => run(() => supabase().from("hasa_weeks").update({ published: !w.published }).eq("id", w.id))}>
                    {w.published ? "Hide" : "Show"}
                  </button>
                  <button className="btn btn-ghost btn-small" onClick={() => setEditingWeek(w.id)}>
                    Edit
                  </button>
                  <button className="btn btn-danger btn-small" disabled={busy} onClick={() => deleteWeek(w)}>
                    Delete
                  </button>
                </div>
              </div>
            )}
            {items.map((x, i) => {
              const arrows = (
                <>
                  <button className="icon-btn" aria-label="Move up" disabled={i === 0 || busy} onClick={() => moveItem(w, i, -1)}>
                    ↑
                  </button>
                  <button className="icon-btn" aria-label="Move down" disabled={i === items.length - 1 || busy} onClick={() => moveItem(w, i, 1)}>
                    ↓
                  </button>
                </>
              );
              if (x.kind === "quiz") {
                const q = x.item;
                return (
                  <div key={`q-${q.id}`} className="lesson-row quiz-row">
                    <div className="row">
                      {arrows}
                      <span className="pill quiz">Quiz</span>
                      <Link href={`/c/${course.id}/quizzes/${q.id}`}>{q.title}</Link>
                    </div>
                    <div className="row">
                      <span className={`pill ${q.published ? "on" : ""}`}>{q.published ? "Published" : "Draft"}</span>
                      <Link className="btn btn-ghost btn-small" href={`/c/${course.id}?tab=quizzes`}>
                        Settings
                      </Link>
                    </div>
                  </div>
                );
              }
              const l = x.item;
              return (
                <div key={l.id} className="lesson-row">
                  <div className="row">
                    {arrows}
                    <Link href={`/c/${course.id}/edit/${l.id}`}>{l.title}</Link>
                  </div>
                  <div className="row">
                    <span className={`pill ${l.published ? "on" : ""}`}>{l.published ? "Published" : "Draft"}</span>
                    <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => run(() => supabase().from("hasa_lessons").update({ published: !l.published }).eq("id", l.id))}>
                      {l.published ? "Unpublish" : "Publish"}
                    </button>
                    <Link className="btn btn-ghost btn-small" href={`/c/${course.id}/lesson/${l.id}`}>
                      View
                    </Link>
                    <button className="btn btn-danger btn-small" disabled={busy} onClick={() => deleteLesson(l)}>
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
            <div className="lesson-row">
              <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => addLesson(w)}>
                + Add lesson
              </button>
              <Link className="btn btn-ghost btn-small" href={`/c/${course.id}/ai-lesson?week=${w.id}`}>
                Make with AI
              </Link>
            </div>
          </section>
        );
      })}
    </div>
  );
}
