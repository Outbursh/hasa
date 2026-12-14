"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export interface QuizListItem {
  id: string;
  title: string;
  term: string | null;
  item_count: number;
  item_seconds: number;
  time_limit_minutes: number | null;
  max_leaves: number;
  opens_at: string | null;
  closes_at: string | null;
  from: string | null;
  to: string | null;
  attempts_left: number;
  in_progress: string | null;
  last_session: string | null;
  best: number | null;
  total: number | null;
  /** written answers still being checked (migration 0017) */
  written_pending?: number;
}

export function quizStatus(q: QuizListItem): { label: string; tone: "on" | "warn" | "" } {
  const now = Date.now();
  if (q.in_progress) return { label: "In progress", tone: "warn" };
  if (q.opens_at && now < new Date(q.opens_at).getTime()) return { label: `Opens ${new Date(q.opens_at).toLocaleString()}`, tone: "" };
  if (q.closes_at && now > new Date(q.closes_at).getTime()) return { label: "Closed", tone: "" };
  if (q.attempts_left <= 0) return { label: "Done", tone: "" };
  return { label: "Open", tone: "on" };
}

/** One quiz as a row in a week's list (student view). */
export function QuizRow({ courseId, q }: { courseId: string; q: QuizListItem }) {
  const st = quizStatus(q);
  return (
    <div className="lesson-row quiz-row">
      <div className="row">
        <span className="pill quiz">Quiz</span>
        <Link href={`/c/${courseId}/quiz/${q.id}`}>{q.title}</Link>
      </div>
      <div className="row">
        {q.best != null && (
          <span className="small">
            Best: <strong>{q.best}</strong>/{q.total}
          </span>
        )}
        {!!q.written_pending && <span className="pill" title="Written answers are checked overnight; your teacher confirms the score">Being checked</span>}
        <span className={`pill ${st.tone}`}>{st.label}</span>
      </div>
    </div>
  );
}

/**
 * Published quizzes in a course, as the signed-in student sees them. Quizzes are normally shown inside their week;
 * `except` lists the ones already shown there, so this only lists the rest (e.g. a quiz placed in a hidden week).
 */
export default function StudentQuizzes({ courseId, except }: { courseId: string; except?: string[] }) {
  const [all, setAll] = useState<QuizListItem[] | null>(null);
  useEffect(() => {
    supabase()
      .rpc("hasa_quiz_student_list", { p_course: courseId })
      .then(({ data }) => setAll((data as QuizListItem[] | null) ?? []));
  }, [courseId]);
  const list = all?.filter((q) => !except?.includes(q.id));
  if (!list?.length) return null;
  return (
    <section className="week">
      <div className="week-head">
        <div>
          <div className="week-num">Quizzes</div>
          <h3 style={{ margin: 0 }}>Check what you&apos;ve learned</h3>
        </div>
      </div>
      {list.map((q) => {
        const st = quizStatus(q);
        return (
          <div key={q.id} className="lesson-row">
            <div>
              <Link href={`/c/${courseId}/quiz/${q.id}`}>{q.title}</Link>
              <div className="small muted">
                {q.from}
                {q.to && q.to !== q.from ? ` → ${q.to}` : ""}
              </div>
            </div>
            <div className="row">
              {q.best != null && (
                <span className="small">
                  Best: <strong>{q.best}</strong>/{q.total}
                </span>
              )}
              {!!q.written_pending && <span className="pill" title="Written answers are checked overnight; your teacher confirms the score">Being checked</span>}
              <span className={`pill ${st.tone}`}>{st.label}</span>
            </div>
          </div>
        );
      })}
    </section>
  );
}
