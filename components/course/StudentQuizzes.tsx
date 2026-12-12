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
}

export function quizStatus(q: QuizListItem): { label: string; tone: "on" | "warn" | "" } {
  const now = Date.now();
  if (q.in_progress) return { label: "In progress", tone: "warn" };
  if (q.opens_at && now < new Date(q.opens_at).getTime()) return { label: `Opens ${new Date(q.opens_at).toLocaleString()}`, tone: "" };
  if (q.closes_at && now > new Date(q.closes_at).getTime()) return { label: "Closed", tone: "" };
  if (q.attempts_left <= 0) return { label: "Done", tone: "" };
  return { label: "Open", tone: "on" };
}

/** Published quizzes in a course, as the signed-in student sees them. */
export default function StudentQuizzes({ courseId }: { courseId: string }) {
  const [list, setList] = useState<QuizListItem[] | null>(null);
  useEffect(() => {
    supabase()
      .rpc("hasa_quiz_student_list", { p_course: courseId })
      .then(({ data }) => setList((data as QuizListItem[] | null) ?? []));
  }, [courseId]);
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
              <span className={`pill ${st.tone}`}>{st.label}</span>
            </div>
          </div>
        );
      })}
    </section>
  );
}
