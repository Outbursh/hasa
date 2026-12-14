"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import { Markdown } from "@/components/LessonBlocks";
import { confirmDialog } from "@/lib/dialog";

/** One written answer as hasa_written_queue returns it (migration 0017). */
export interface WrittenMark {
  id: string;
  session_id: string;
  item_index: number;
  status: "waiting" | "suggested" | "confirmed";
  student: string | null;
  attempt_no: number;
  quiz_id: string;
  quiz: string;
  question_id: string | null;
  prompt: string | null;
  model: string | null;
  rubric: string | null;
  answer: string | null;
  max_points: number;
  suggested_points: number | null;
  suggested_reason: string | null;
  suggested_at: string | null;
  final_points: number | null;
  teacher_note: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
  submitted_at: string;
}

/** Loads the written answers still to confirm. `ready` is false until migration 0017 is in the database. */
export function useWrittenQueue(courseId: string, quizId?: string) {
  const [marks, setMarks] = useState<WrittenMark[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: err } = await supabase().rpc("hasa_written_queue", { p_course: courseId, p_quiz: quizId ?? null });
    if (err) {
      // function missing (0017 not applied yet): show nothing
      setReady(false);
      if (!/hasa_written_queue|PGRST202|schema cache/i.test(`${err.message} ${err.code}`)) setError(friendlyError(err));
      return;
    }
    setReady(true);
    setError(null);
    setMarks((data ?? []) as WrittenMark[]);
  }, [courseId, quizId]);
  useEffect(() => {
    load();
  }, [load]);
  return { marks, ready, error, reload: load };
}

function MarkCard({ m, showQuiz, onDone }: { m: WrittenMark; showQuiz: boolean; onDone: () => void }) {
  const [points, setPoints] = useState(m.suggested_points != null ? String(m.suggested_points) : "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  async function confirm(p: string) {
    const n = Number(p);
    if (p.trim() === "" || isNaN(n) || n < 0 || n > m.max_points) return setError(`Enter a score from 0 to ${m.max_points}.`);
    setBusy(true);
    setError(null);
    const { error: err } = await supabase().rpc("hasa_written_confirm", { p_mark: m.id, p_points: n, p_note: note.trim() || null });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setLeaving(true);
    setTimeout(onDone, 260);
  }

  return (
    <article className={`wm-card${leaving ? " leaving" : ""}`}>
      <header className="wm-head">
        <div>
          <strong>{m.student ?? "Student"}</strong>
          <span className="small muted">
            {showQuiz ? ` · ${m.quiz}` : ""} · attempt {m.attempt_no} · item {m.item_index + 1} · {new Date(m.submitted_at).toLocaleString()}
          </span>
        </div>
        <span className={`pill ${m.status === "suggested" ? "on" : ""}`}>{m.status === "suggested" ? "Suggestion ready" : "Waiting for tonight's check"}</span>
      </header>
      {m.prompt && (
        <div className="wm-prompt small">
          <Markdown>{m.prompt}</Markdown>
        </div>
      )}
      <div className="wm-answer">{m.answer}</div>
      <details className="wm-key small">
        <summary>Model answer{m.rubric ? " and rubric" : ""}</summary>
        <p>{m.model}</p>
        {m.rubric && <p style={{ whiteSpace: "pre-line" }}>{m.rubric}</p>}
      </details>
      {m.status === "suggested" && (
        <div className="wm-suggest">
          <div className="wm-suggest-head">
            <span className="wm-ai">Claude&apos;s suggestion</span>
            <strong>
              {m.suggested_points} / {m.max_points}
            </strong>
          </div>
          <p>{m.suggested_reason}</p>
        </div>
      )}
      <div className="wm-actions">
        <label className="wm-points">
          <span className="small muted">Score</span>
          <input type="number" min={0} max={m.max_points} step="0.5" value={points} onChange={(e) => setPoints(e.target.value)} aria-label="Score" />
          <span className="small muted">/ {m.max_points}</span>
        </label>
        <input
          type="text"
          className="wm-note"
          value={note}
          maxLength={600}
          onChange={(e) => setNote(e.target.value)}
          placeholder={m.status === "suggested" ? "Note to the student (optional; otherwise they see the reason above)" : "Note to the student (optional)"}
          aria-label="Note to the student"
        />
        {m.status === "suggested" && points === String(m.suggested_points) ? (
          <button className="btn btn-accent btn-small" disabled={busy} onClick={() => confirm(points)}>
            {busy ? "Saving…" : "Accept"}
          </button>
        ) : (
          <button className="btn btn-small" disabled={busy} onClick={() => confirm(points)}>
            {busy ? "Saving…" : "Confirm score"}
          </button>
        )}
      </div>
      {error && <div className="notice bad small">{error}</div>}
    </article>
  );
}

/**
 * Written answers to confirm, for a course (Quizzes tab) or one quiz (its results page). The overnight review suggests a
 * score and a reason; only the score the teacher confirms counts and reaches the student.
 */
export default function WrittenMarks({
  courseId,
  quizId,
  onChange,
  hideWhenEmpty,
}: {
  courseId: string;
  quizId?: string;
  onChange?: () => void;
  /** the course's Quizzes tab shows the panel only when something needs confirming */
  hideWhenEmpty?: boolean;
}) {
  const { marks, ready, error, reload } = useWrittenQueue(courseId, quizId);
  const [acceptingAll, setAcceptingAll] = useState(false);
  if (!ready && !error) return null;
  if (hideWhenEmpty && !marks.length && !error) return null;
  const suggested = marks.filter((m) => m.status === "suggested");

  async function acceptAll() {
    if (!(await confirmDialog(`Accept all ${suggested.length} suggested scores as they are? Students will see them. Read the answers first; you can still change a score later.`, { confirmLabel: "Accept all" }))) return;
    setAcceptingAll(true);
    for (const m of suggested) {
      await supabase().rpc("hasa_written_confirm", { p_mark: m.id, p_points: m.suggested_points, p_note: null });
    }
    setAcceptingAll(false);
    await reload();
    onChange?.();
  }

  return (
    <section className="written-marks card">
      <div className="spread">
        <div>
          <h3 style={{ margin: 0 }}>Written answers to confirm</h3>
          <p className="small muted" style={{ margin: ".2rem 0 0" }}>
            Checked every night at 1:35 AM. Students see a score only after you confirm it.
          </p>
        </div>
        {suggested.length > 1 && (
          <button className="btn btn-ghost btn-small" disabled={acceptingAll} onClick={acceptAll}>
            {acceptingAll ? "Accepting…" : `Accept all ${suggested.length} suggestions`}
          </button>
        )}
      </div>
      {error && <div className="notice bad small">{error}</div>}
      {!marks.length && <p className="small muted wm-empty">Nothing to confirm. ✓</p>}
      <div className="wm-list">
        {marks.map((m) => (
          <MarkCard
            key={m.id}
            m={m}
            showQuiz={!quizId}
            onDone={() => {
              reload();
              onChange?.();
            }}
          />
        ))}
      </div>
    </section>
  );
}
