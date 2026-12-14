"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabase, friendlyError } from "@/lib/supabase";
import { loadOrderedLessons, lessonLabel } from "@/lib/lessons";
import { confirmDialog } from "@/lib/dialog";
import { Markdown } from "@/components/LessonBlocks";
import type { Course, OrderedLesson, Question } from "@/lib/types";

type Draft = {
  id?: string;
  lesson_id: string;
  kind: "mc" | "numeric" | "written";
  prompt: string;
  choices: string[];
  correctIndex: number;
  value: string;
  tol: string;
  tol_type: "pct" | "abs";
  unit: string;
  model: string;
  rubric: string;
  explanation: string;
  points: string;
  seconds: string;
  active: boolean;
  practice: boolean;
};

const blank = (lessonId: string): Draft => ({
  lesson_id: lessonId,
  kind: "mc",
  prompt: "",
  choices: ["", "", "", ""],
  correctIndex: 0,
  value: "",
  tol: "1",
  tol_type: "pct",
  unit: "",
  model: "",
  rubric: "",
  explanation: "",
  points: "1",
  seconds: "",
  active: true,
  practice: false,
});

function toDraft(q: Question): Draft {
  return {
    id: q.id,
    lesson_id: q.lesson_id ?? "",
    kind: q.kind,
    prompt: q.prompt,
    choices: q.kind === "mc" ? [...q.choices] : ["", "", "", ""],
    correctIndex: q.correct.index ?? 0,
    value: q.correct.value != null ? String(q.correct.value) : "",
    tol: q.correct.tol != null ? String(q.correct.tol) : "1",
    tol_type: q.correct.tol_type ?? "pct",
    unit: q.correct.unit ?? "",
    model: q.correct.model ?? "",
    rubric: q.correct.rubric ?? "",
    explanation: q.explanation ?? "",
    points: String(q.points),
    seconds: q.seconds ? String(q.seconds) : "",
    active: q.active,
    practice: !!q.practice,
  };
}

function draftProblem(d: Draft): string | null {
  if (!d.lesson_id) return "Choose the lesson this question belongs to.";
  if (!d.prompt.trim()) return "Write the question.";
  if (d.kind === "mc") {
    const filled = d.choices.map((c) => c.trim()).filter(Boolean);
    if (filled.length < 2) return "Give at least two choices.";
    if (!d.choices[d.correctIndex]?.trim()) return "Mark which filled-in choice is correct.";
  } else if (d.kind === "written") {
    if (!d.model.trim()) return "Write the model answer: the overnight check compares students' answers with it.";
    if (d.practice) return "Written questions can't be practice questions (practice answers are checked instantly).";
  } else {
    if (d.value.trim() === "" || isNaN(Number(d.value))) return "Enter the correct numeric answer.";
    if (d.tol.trim() === "" || isNaN(Number(d.tol)) || Number(d.tol) < 0) return "Enter a tolerance (0 or more).";
  }
  if (!(Number(d.points) > 0)) return "Points must be more than 0.";
  if (d.seconds && !(Number(d.seconds) >= 10 && Number(d.seconds) <= 1800)) return "Time per item must be 10–1800 seconds, or empty to use the quiz's.";
  return null;
}

function Editor({
  draft,
  lessons,
  practiceReady,
  writtenReady,
  onCancel,
  onSaved,
}: {
  draft: Draft;
  lessons: OrderedLesson[];
  /** false until migration 0017 adds written questions */
  writtenReady: boolean;
  /** false until migration 0012 adds hasa_questions.practice: then the field is neither shown nor sent */
  practiceReady: boolean;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [d, setD] = useState<Draft>(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const p = draftProblem(d);
    if (p) return setError(p);
    setBusy(true);
    // drop empty choices but keep the correct one pointing at the same text
    let choices: string[] = [];
    let correctIndex = 0;
    if (d.kind === "mc") {
      d.choices.forEach((c, i) => {
        if (!c.trim()) return;
        if (i === d.correctIndex) correctIndex = choices.length;
        choices.push(c.trim());
      });
    }
    const row = {
      lesson_id: d.lesson_id,
      kind: d.kind,
      prompt: d.prompt.trim(),
      choices,
      correct:
        d.kind === "mc"
          ? { index: correctIndex }
          : d.kind === "written"
            ? { model: d.model.trim(), ...(d.rubric.trim() ? { rubric: d.rubric.trim() } : {}) }
            : { value: Number(d.value), tol: Number(d.tol), tol_type: d.tol_type, ...(d.unit.trim() ? { unit: d.unit.trim() } : {}) },
      explanation: d.explanation.trim() || null,
      points: Number(d.points),
      seconds: d.seconds ? Number(d.seconds) : null,
      active: d.active,
      ...(practiceReady ? { practice: d.kind === "written" ? false : d.practice } : {}),
    };
    const sb = supabase();
    const res = d.id
      ? await sb.from("hasa_questions").update(row).eq("id", d.id)
      : await sb.from("hasa_questions").insert({ ...row, course_id: (draft as Draft & { course_id?: string }).course_id });
    setBusy(false);
    if (res.error) return setError(friendlyError(res.error));
    onSaved();
  }

  return (
    <form className="card" onSubmit={save} style={{ borderColor: "var(--accent)" }}>
      <h3>{d.id ? "Edit question" : "New question"}</h3>
      <div className="row" style={{ alignItems: "flex-start" }}>
        <div className="field" style={{ flex: "2 1 260px" }}>
          <label>Lesson</label>
          <select value={d.lesson_id} onChange={(e) => set("lesson_id", e.target.value)}>
            <option value="">Choose…</option>
            {lessons.map((l) => (
              <option key={l.id} value={l.id}>
                {lessonLabel(l)}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ flex: "1 1 160px" }}>
          <label>Type</label>
          <select value={d.kind} onChange={(e) => set("kind", e.target.value as Draft["kind"])}>
            <option value="mc">Multiple choice</option>
            <option value="numeric">Numeric answer</option>
            {(writtenReady || d.kind === "written") && <option value="written">Written answer (checked overnight)</option>}
          </select>
        </div>
      </div>
      <div className="field">
        <label>Question</label>
        <textarea value={d.prompt} onChange={(e) => set("prompt", e.target.value)} placeholder="Markdown and $math$ work here, e.g. Find the area using Simpson's rule if $W = 0.5$ cm…" />
      </div>
      {d.kind === "mc" ? (
        <div className="field">
          <label>Choices (select the correct one)</label>
          {d.choices.map((c, i) => (
            <div key={i} className="row" style={{ marginBottom: ".35rem" }}>
              <input type="radio" name="correct" checked={d.correctIndex === i} onChange={() => set("correctIndex", i)} aria-label={`Choice ${String.fromCharCode(65 + i)} is correct`} />
              <strong style={{ width: "1.2rem" }}>{String.fromCharCode(65 + i)}</strong>
              <input type="text" value={c} onChange={(e) => setD((x) => ({ ...x, choices: x.choices.map((y, k) => (k === i ? e.target.value : y)) }))} style={{ flex: 1 }} />
              <button type="button" className="icon-btn" aria-label="Remove choice" disabled={d.choices.length <= 2} onClick={() => setD((x) => ({ ...x, choices: x.choices.filter((_, k) => k !== i), correctIndex: x.correctIndex === i ? 0 : x.correctIndex > i ? x.correctIndex - 1 : x.correctIndex }))}>
                ✕
              </button>
            </div>
          ))}
          {d.choices.length < 6 && (
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setD((x) => ({ ...x, choices: [...x.choices, ""] }))}>
              + Add choice
            </button>
          )}
          <div className="hint">Choices are shuffled for each student.</div>
        </div>
      ) : d.kind === "written" ? (
        <>
          <div className="field">
            <label>Model answer</label>
            <textarea value={d.model} onChange={(e) => set("model", e.target.value)} placeholder="What a full-marks answer says, in a few sentences." />
          </div>
          <div className="field">
            <label>How to score it (rubric, optional but recommended)</label>
            <textarea
              style={{ minHeight: "4rem" }}
              value={d.rubric}
              onChange={(e) => set("rubric", e.target.value)}
              placeholder={"2 pts: names the 1-4-2-4-1 weights\n2 pts: multiplies by h/3\n1 pt: says the strips must be even"}
            />
            <div className="hint">
              Students type their answer. The 1:35 AM check suggests a score and a reason using this rubric; you confirm or change it under
              Quizzes → Written answers. Students see the score the next day, after you confirm.
            </div>
          </div>
        </>
      ) : (
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="field" style={{ flex: "1 1 140px" }}>
            <label>Correct answer</label>
            <input type="text" inputMode="decimal" value={d.value} onChange={(e) => set("value", e.target.value)} placeholder="32.40" />
          </div>
          <div className="field" style={{ flex: "1 1 120px" }}>
            <label>Tolerance</label>
            <input type="text" inputMode="decimal" value={d.tol} onChange={(e) => set("tol", e.target.value)} />
          </div>
          <div className="field" style={{ flex: "1 1 120px" }}>
            <label>Tolerance is</label>
            <select value={d.tol_type} onChange={(e) => set("tol_type", e.target.value as Draft["tol_type"])}>
              <option value="pct">± percent</option>
              <option value="abs">± amount</option>
            </select>
          </div>
          <div className="field" style={{ flex: "1 1 100px" }}>
            <label>Unit (shown)</label>
            <input type="text" value={d.unit} onChange={(e) => set("unit", e.target.value)} placeholder="cm²" />
          </div>
        </div>
      )}
      <div className="field">
        <label>Explanation (shown in the review, optional)</label>
        <textarea style={{ minHeight: "4rem" }} value={d.explanation} onChange={(e) => set("explanation", e.target.value)} />
      </div>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div className="field" style={{ width: 110 }}>
          <label>Points</label>
          <input type="number" min={0.5} step="0.5" value={d.points} onChange={(e) => set("points", e.target.value)} />
        </div>
        <div className="field" style={{ width: 170 }}>
          <label>Seconds (optional)</label>
          <input type="number" min={10} max={1800} value={d.seconds} placeholder="quiz default" onChange={(e) => set("seconds", e.target.value)} />
        </div>
        <label className="checkbox field">
          <input type="checkbox" checked={d.active} onChange={(e) => set("active", e.target.checked)} /> Active (used in quizzes)
        </label>
        {practiceReady && d.kind !== "written" && (
          <label className="checkbox field">
            <input type="checkbox" checked={d.practice} onChange={(e) => set("practice", e.target.checked)} /> Practice (shown at the end of its lesson)
          </label>
        )}
      </div>
      {practiceReady && d.practice && (
        <div className="hint" style={{ marginTop: "-.3rem" }}>
          Students can try this question at the end of the lesson and see its answer and explanation.
          {d.active && <strong> It is also Active, so students could learn it before a graded quiz. Usually leave practice questions off Active.</strong>}
        </div>
      )}
      {error && <div className="notice bad">{error}</div>}
      <div className="row">
        <button className="btn btn-accent btn-small" disabled={busy}>
          {busy ? "Saving…" : "Save question"}
        </button>
        <button type="button" className="btn btn-ghost btn-small" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function QuestionBankTab({ course }: { course: Course }) {
  const [lessons, setLessons] = useState<OrderedLesson[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [filter, setFilter] = useState("all");
  const [show, setShow] = useState<"all" | "active" | "draft">("all");
  const [editing, setEditing] = useState<(Draft & { course_id?: string }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flags, setFlags] = useState<Map<string, { hold: boolean; n: number }>>(new Map());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [practiceReady, setPracticeReady] = useState(false);
  const [writtenReady, setWrittenReady] = useState(false);
  // ?q=<question id> (from a review note): show that question's lesson, scroll to it and highlight it
  const target = useSearchParams().get("q");
  const [focused, setFocused] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ lessons: ls, error: e1 }, q, rv, pr, wq] = await Promise.all([
      loadOrderedLessons(course.id),
      supabase().from("hasa_questions").select("*").eq("course_id", course.id).order("created_at"),
      supabase().from("hasa_reviews").select("question_id, hold").eq("course_id", course.id).not("question_id", "is", null).in("status", ["open", "teacher_replied"]),
      // does the practice column exist yet (migration 0012)?
      supabase().from("hasa_questions").select("practice", { count: "exact", head: true }).eq("course_id", course.id),
      // are written questions available yet (migration 0017)?
      supabase().rpc("hasa_written_queue", { p_course: course.id }),
    ]);
    setPracticeReady(!pr.error);
    setWrittenReady(!wq.error);
    const fm = new Map<string, { hold: boolean; n: number }>();
    for (const r of (rv.data ?? []) as { question_id: string; hold: boolean }[]) {
      const cur = fm.get(r.question_id) ?? { hold: false, n: 0 };
      fm.set(r.question_id, { hold: cur.hold || r.hold, n: cur.n + 1 });
    }
    setFlags(fm);
    const err = e1 || q.error;
    setError(err ? friendlyError(err) : null);
    setLessons(ls);
    setQuestions((q.data ?? []) as Question[]);
    setLoading(false);
  }, [course.id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (loading || !target || focused === target) return;
    const q = questions.find((x) => x.id === target);
    if (!q) return;
    setFocused(target);
    setFilter(q.lesson_id ?? "none");
    setShow("all");
    setEditing(null);
    // after the filtered list renders
    setTimeout(() => document.querySelector(`[data-q="${target}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  }, [loading, target, focused, questions]);

  // Batch actions apply only to what's on screen: clear the selection when the filter changes.
  useEffect(() => {
    setSelected(new Set());
  }, [filter, show]);

  const lessonIndex = useMemo(() => new Map(lessons.map((l, i) => [l.id, i])), [lessons]);
  const visible = questions
    .filter((q) => filter === "all" || (filter === "none" ? !q.lesson_id : q.lesson_id === filter))
    .filter((q) => show === "all" || (show === "active" ? q.active : !q.active))
    .sort((a, b) => (lessonIndex.get(a.lesson_id ?? "") ?? 1e9) - (lessonIndex.get(b.lesson_id ?? "") ?? 1e9));

  async function toggle(q: Question) {
    const { error: err } = await supabase().from("hasa_questions").update({ active: !q.active }).eq("id", q.id);
    if (err) return setError(friendlyError(err));
    setQuestions((qs) => qs.map((x) => (x.id === q.id ? { ...x, active: !q.active } : x)));
  }

  function pick(id: string, on: boolean) {
    setSelected((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function setActiveMany(active: boolean) {
    const ids = [...selected];
    if (!ids.length || batchBusy) return;
    if (active) {
      const held = ids.filter((id) => flags.get(id)?.hold).length;
      const msg = `Activate ${ids.length} question${ids.length === 1 ? "" : "s"}? Students will get ${ids.length === 1 ? "it" : "them"} in quizzes that cover ${ids.length === 1 ? "its lesson" : "their lessons"}.` +
        (held ? ` ${held} of them ${held === 1 ? "is" : "are"} held by a review note and stay${held === 1 ? "s" : ""} out of quizzes until the note is resolved.` : "") +
        " Check the answer keys first.";
      if (!(await confirmDialog(msg, { confirmLabel: "Activate" }))) return;
    }
    setBatchBusy(true);
    const { error: err } = await supabase().from("hasa_questions").update({ active }).in("id", ids).eq("course_id", course.id);
    setBatchBusy(false);
    if (err) return setError(friendlyError(err));
    setError(null);
    setQuestions((qs) => qs.map((x) => (selected.has(x.id) ? { ...x, active } : x)));
    setSelected(new Set());
  }

  async function remove(q: Question) {
    if (!(await confirmDialog("Delete this question? Past quiz attempts keep their scores, but their review will no longer show it.", { danger: true, confirmLabel: "Delete question" }))) return;
    const { error: err } = await supabase().from("hasa_questions").delete().eq("id", q.id);
    if (err) return setError(friendlyError(err));
    await load();
  }

  if (loading) return <p className="center-note">Loading questions…</p>;
  const countFor = (id: string) => questions.filter((q) => q.lesson_id === id && q.active).length;

  return (
    <div>
      {error && <div className="notice bad">{error}</div>}
      <p className="muted small" style={{ marginTop: 0 }}>
        Tag each question to a lesson. A quiz draws its questions from the lessons in its range, so a topic that spans several weeks is just a wider range.
        Only <strong>active</strong> questions are used.
      </p>
      <div className="row" style={{ marginBottom: ".8rem" }}>
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ flex: "2 1 260px" }} aria-label="Filter by lesson">
          <option value="all">All lessons ({questions.length})</option>
          {lessons.map((l) => (
            <option key={l.id} value={l.id}>
              {lessonLabel(l)} ({countFor(l.id)} active)
            </option>
          ))}
          <option value="none">No lesson</option>
        </select>
        <select value={show} onChange={(e) => setShow(e.target.value as typeof show)} style={{ flex: "1 1 140px" }} aria-label="Show">
          <option value="all">Active and drafts</option>
          <option value="active">Active only</option>
          <option value="draft">Drafts only</option>
        </select>
        <button className="btn btn-small" disabled={!lessons.length} onClick={() => setEditing({ ...blank(filter !== "all" && filter !== "none" ? filter : lessons[0]?.id ?? ""), course_id: course.id })}>
          + New question
        </button>
      </div>
      {!lessons.length && <p className="muted">Add a lesson first; questions belong to lessons.</p>}
      {visible.length > 0 && (
        <div className="row batch-bar">
          <label className="checkbox" style={{ margin: 0 }}>
            <input
              type="checkbox"
              checked={visible.length > 0 && visible.every((q) => selected.has(q.id))}
              onChange={(e) => setSelected(e.target.checked ? new Set(visible.map((q) => q.id)) : new Set())}
            />{" "}
            Select all shown ({visible.length})
          </label>
          {selected.size > 0 && (
            <>
              <span className="small muted">{selected.size} selected</span>
              <button className="btn btn-small" disabled={batchBusy} onClick={() => setActiveMany(true)}>Activate selected</button>
              <button className="btn btn-ghost btn-small" disabled={batchBusy} onClick={() => setActiveMany(false)}>Make selected drafts</button>
              <button className="btn btn-ghost btn-small" onClick={() => setSelected(new Set())}>Clear</button>
            </>
          )}
        </div>
      )}
      {editing && !editing.id && (
        <Editor
          draft={editing}
          lessons={lessons}
          practiceReady={practiceReady}
          writtenReady={writtenReady}
          onCancel={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await load();
          }}
        />
      )}
      {visible.map((q, n) =>
        editing?.id === q.id ? (
          <Editor
            key={q.id}
            draft={editing}
            lessons={lessons}
            practiceReady={practiceReady}
            writtenReady={writtenReady}
            onCancel={() => setEditing(null)}
            onSaved={async () => {
              setEditing(null);
              await load();
            }}
          />
        ) : (
          <div key={q.id} data-q={q.id} className={`card${focused === q.id ? " focus-ring" : ""}`} style={{ marginTop: ".7rem", opacity: q.active ? 1 : 0.75 }}>
            <div className="spread">
              <span className="small muted">
                <input type="checkbox" aria-label="Select question" checked={selected.has(q.id)} onChange={(e) => pick(q.id, e.target.checked)} style={{ marginRight: ".4rem", verticalAlign: "middle" }} />
                {n + 1}. {q.lesson_id && lessonIndex.has(q.lesson_id) ? lessonLabel(lessons[lessonIndex.get(q.lesson_id)!]) : "No lesson"} ·{" "}
                {q.kind === "mc" ? "Multiple choice" : q.kind === "written" ? "Written" : "Numeric"} · {q.points} pt{q.points === 1 ? "" : "s"}
              </span>
              <span className="row" style={{ gap: ".3rem" }}>
                {flags.get(q.id) && (
                  <a className="pill warn" href={`/c/${course.id}?tab=reviews`} title="Open review notes for this question">
                    {flags.get(q.id)!.hold ? "Held: review note" : "Review note"}
                  </a>
                )}
                {q.practice && <span className="pill on" title="Shown at the end of its lesson as an ungraded practice question">Practice</span>}
                <span className={`pill ${q.active ? "on" : "warn"}`}>{q.active ? "Active" : "Draft"}</span>
              </span>
            </div>
            <div className="mt" style={{ marginTop: ".4rem" }}>
              <Markdown>{q.prompt}</Markdown>
            </div>
            {q.kind === "mc" ? (
              <ol type="A" style={{ margin: ".2rem 0 .4rem", paddingLeft: "1.4rem" }}>
                {q.choices.map((c, i) => (
                  <li key={i} style={i === q.correct.index ? { fontWeight: 700, color: "var(--teal)" } : undefined}>
                    {c}
                    {i === q.correct.index ? " ✓" : ""}
                  </li>
                ))}
              </ol>
            ) : q.kind === "written" ? (
              <div className="small written-key">
                <div>
                  <strong>Model answer:</strong> {q.correct.model}
                </div>
                {q.correct.rubric && (
                  <div style={{ whiteSpace: "pre-line" }}>
                    <strong>Rubric:</strong> {q.correct.rubric}
                  </div>
                )}
              </div>
            ) : (
              <p className="small" style={{ margin: ".2rem 0 .4rem" }}>
                Answer: <strong>{q.correct.value}</strong> {q.correct.unit} (± {q.correct.tol}
                {q.correct.tol_type === "abs" ? "" : "%"})
              </p>
            )}
            <div className="row">
              <button className="btn btn-ghost btn-small" onClick={() => setEditing({ ...toDraft(q), course_id: course.id })}>
                Edit
              </button>
              <button className="btn btn-ghost btn-small" onClick={() => toggle(q)}>
                {q.active ? "Make draft" : "Activate"}
              </button>
              <button className="btn btn-danger btn-small" onClick={() => remove(q)}>
                Delete
              </button>
            </div>
          </div>
        ),
      )}
      {!visible.length && lessons.length > 0 && !editing && <p className="muted">No questions here yet.</p>}
    </div>
  );
}
