"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import type { Course, Lesson, Quiz, Week } from "@/lib/types";
import StudentQuizzes, { QuizRow, type QuizListItem } from "@/components/course/StudentQuizzes";
import { quizWeek, weekItems } from "@/lib/weekItems";

type LessonLite = Pick<Lesson, "id" | "week_id" | "title" | "position" | "published">;
type QuizPlace = Pick<Quiz, "id" | "week_id" | "position" | "created_at" | "start_lesson_id" | "end_lesson_id">;

/** Published weeks with their published lessons and quizzes in the teacher's order. Teachers see everything through RLS, so filter here too. */
export default function StudentView({ course, previewAsTeacher }: { course: Course; previewAsTeacher?: boolean }) {
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [lessons, setLessons] = useState<LessonLite[]>([]);
  const [places, setPlaces] = useState<QuizPlace[]>([]);
  const [quizInfo, setQuizInfo] = useState<Map<string, QuizListItem>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const sb = supabase();
      const [w, l, qp, ql] = await Promise.all([
        sb.from("hasa_weeks").select("*").eq("course_id", course.id).eq("published", true).order("number"),
        sb.from("hasa_lessons").select("id, week_id, title, position, published").eq("course_id", course.id).eq("published", true).order("position"),
        sb.from("hasa_quizzes").select("id, week_id, position, created_at, start_lesson_id, end_lesson_id").eq("course_id", course.id).eq("published", true),
        sb.rpc("hasa_quiz_student_list", { p_course: course.id }),
      ]);
      if (!active) return;
      const err = w.error || l.error;
      if (err) setError(friendlyError(err));
      const ws = (w.data ?? []) as Week[];
      const ls = (l.data ?? []) as LessonLite[];
      setWeeks(ws);
      setLessons(ls);
      setPlaces(qp.error ? [] : ((qp.data ?? []) as QuizPlace[]).map((x) => ({ ...x, week_id: quizWeek(x, ls, ws) })));
      setQuizInfo(new Map(((ql.data ?? []) as QuizListItem[]).map((q) => [q.id, q])));
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [course.id]);

  if (loading) return <p className="center-note">Loading lessons…</p>;
  if (error) return <div className="notice bad">{error}</div>;

  // quizzes shown inside a visible week; any others (hidden week, or before migration 0013) are listed on their own
  const visibleWeeks = new Set(weeks.map((w) => w.id));
  const placed = places.filter((p) => p.week_id && visibleWeeks.has(p.week_id) && quizInfo.has(p.id));
  const placedIds = placed.map((p) => p.id);

  if (!weeks.length)
    return (
      <div>
        <StudentQuizzes courseId={course.id} />
        <p className="muted">{previewAsTeacher ? "No published weeks yet. Students will see an empty course." : "Your teacher hasn't posted any lessons yet. Check back soon."}</p>
      </div>
    );

  return (
    <div>
      <StudentQuizzes courseId={course.id} except={placedIds} />
      {weeks.map((w) => {
        const items = weekItems(
          lessons.filter((l) => l.week_id === w.id),
          placed.filter((p) => p.week_id === w.id),
        );
        let n = 0;
        return (
          <section key={w.id} className="week">
            <div className="week-head">
              <div>
                <div className="week-num">Week {w.number}</div>
                <h3 style={{ margin: 0 }}>{w.title || `Week ${w.number}`}</h3>
                {w.summary && <p className="small muted" style={{ margin: ".2rem 0 0" }}>{w.summary}</p>}
              </div>
            </div>
            {items.length ? (
              items.map((x) =>
                x.kind === "quiz" ? (
                  <QuizRow key={`q-${x.item.id}`} courseId={course.id} q={quizInfo.get(x.item.id)!} />
                ) : (
                  <div key={x.item.id} className="lesson-row">
                    <Link href={`/c/${course.id}/lesson/${x.item.id}`}>
                      {++n}. {x.item.title}
                    </Link>
                  </div>
                ),
              )
            ) : (
              <div className="empty">No lessons in this week yet.</div>
            )}
          </section>
        );
      })}
    </div>
  );
}
