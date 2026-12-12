"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import type { Course, Lesson, Week } from "@/lib/types";
import StudentQuizzes from "@/components/course/StudentQuizzes";

type LessonLite = Pick<Lesson, "id" | "week_id" | "title" | "position" | "published">;

/** Published weeks and their published lessons. Teachers see everything through RLS, so filter here too. */
export default function StudentView({ course, previewAsTeacher }: { course: Course; previewAsTeacher?: boolean }) {
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [lessons, setLessons] = useState<LessonLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const sb = supabase();
      const [w, l] = await Promise.all([
        sb.from("hasa_weeks").select("*").eq("course_id", course.id).eq("published", true).order("number"),
        sb.from("hasa_lessons").select("id, week_id, title, position, published").eq("course_id", course.id).eq("published", true).order("position"),
      ]);
      if (!active) return;
      const err = w.error || l.error;
      if (err) setError(friendlyError(err));
      setWeeks((w.data ?? []) as Week[]);
      setLessons((l.data ?? []) as LessonLite[]);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [course.id]);

  if (loading) return <p className="center-note">Loading lessons…</p>;
  if (error) return <div className="notice bad">{error}</div>;
  if (!weeks.length)
    return (
      <div>
        <StudentQuizzes courseId={course.id} />
        <p className="muted">{previewAsTeacher ? "No published weeks yet. Students will see an empty course." : "Your teacher hasn't posted any lessons yet. Check back soon."}</p>
      </div>
    );

  return (
    <div>
      <StudentQuizzes courseId={course.id} />
      {weeks.map((w) => {
        const ls = lessons.filter((l) => l.week_id === w.id);
        return (
          <section key={w.id} className="week">
            <div className="week-head">
              <div>
                <div className="week-num">Week {w.number}</div>
                <h3 style={{ margin: 0 }}>{w.title || `Week ${w.number}`}</h3>
                {w.summary && <p className="small muted" style={{ margin: ".2rem 0 0" }}>{w.summary}</p>}
              </div>
            </div>
            {ls.length ? (
              ls.map((l, i) => (
                <div key={l.id} className="lesson-row">
                  <Link href={`/c/${course.id}/lesson/${l.id}`}>
                    {i + 1}. {l.title}
                  </Link>
                </div>
              ))
            ) : (
              <div className="empty">No lessons in this week yet.</div>
            )}
          </section>
        );
      })}
    </div>
  );
}
