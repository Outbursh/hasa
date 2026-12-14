"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { RequireAuth, useAuth } from "@/lib/auth";
import { markLessonSeen } from "@/components/WelcomeChecklist";
import { supabase, friendlyError } from "@/lib/supabase";
import LessonBlocks from "@/components/LessonBlocks";
import LessonPractice from "@/components/LessonPractice";
import type { Course, Lesson, Week } from "@/lib/types";

type Nav = { id: string; title: string } | null;

function LessonPage() {
  const { id, lessonId } = useParams<{ id: string; lessonId: string }>();
  const { profile } = useAuth();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [week, setWeek] = useState<Week | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [isTeacher, setIsTeacher] = useState(false);
  const [prev, setPrev] = useState<Nav>(null);
  const [next, setNext] = useState<Nav>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      const sb = supabase();
      const [l, c, t] = await Promise.all([
        sb.from("hasa_lessons").select("*").eq("id", lessonId).eq("course_id", id).maybeSingle(),
        sb.from("hasa_courses").select("*").eq("id", id).maybeSingle(),
        sb.rpc("hasa_is_teacher_of", { p_course: id }),
      ]);
      if (!active) return;
      if (l.error) setError(friendlyError(l.error));
      const les = (l.data as Lesson | null) ?? null;
      setLesson(les);
      setCourse((c.data as Course | null) ?? null);
      const teacher = t.data === true;
      setIsTeacher(teacher);
      if (les) {
        // Order across the course: by week number, then lesson position. Students only get published ones (RLS).
        const [w, all] = await Promise.all([
          sb.from("hasa_weeks").select("*").eq("course_id", id).order("number"),
          sb.from("hasa_lessons").select("id, title, week_id, position, published").eq("course_id", id),
        ]);
        if (!active) return;
        const weeks = (w.data ?? []) as Week[];
        setWeek(weeks.find((x) => x.id === les.week_id) ?? null);
        const wOrder = new Map(weeks.filter((x) => teacher || x.published).map((x, i) => [x.id, i]));
        const seq = ((all.data ?? []) as Pick<Lesson, "id" | "title" | "week_id" | "position" | "published">[])
          .filter((x) => wOrder.has(x.week_id) && (teacher || x.published))
          .sort((a, b) => wOrder.get(a.week_id)! - wOrder.get(b.week_id)! || a.position - b.position);
        const i = seq.findIndex((x) => x.id === les.id);
        setPrev(i > 0 ? { id: seq[i - 1].id, title: seq[i - 1].title } : null);
        setNext(i >= 0 && i < seq.length - 1 ? { id: seq[i + 1].id, title: seq[i + 1].title } : null);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [id, lessonId]);

  useEffect(() => {
    if (lesson && profile) markLessonSeen(profile.id);
  }, [lesson, profile]);

  if (loading) return <div className="center-note">Loading lesson…</div>;
  if (!lesson)
    return (
      <div className="narrow card">
        <h1>Lesson not available</h1>
        <p>{error ?? "This lesson isn't published yet, or you're not in this course."}</p>
        <Link className="btn btn-ghost" href={`/c/${id}`}>
          Back to the course
        </Link>
      </div>
    );

  return (
    <article className="reading">
      <div className="spread">
        <Link href={`/c/${id}`} className="small">
          ← {course?.code ?? "Course"}
        </Link>
        {isTeacher && (
          <div className="row">
            {!lesson.published && <span className="pill warn">Draft — students can&apos;t see this</span>}
            {week && !week.published && <span className="pill warn">Week hidden</span>}
            <Link className="btn btn-small" href={`/c/${id}/edit/${lesson.id}`}>
              Edit
            </Link>
          </div>
        )}
      </div>
      {week && (
        <div className="week-num mt">
          Week {week.number}
          {week.title ? ` · ${week.title}` : ""}
        </div>
      )}
      <h1 style={{ marginTop: ".3rem" }}>{lesson.title}</h1>
      <LessonBlocks blocks={lesson.blocks} grading={course?.grading} />
      <LessonPractice courseId={id} lessonId={lesson.id} />
      <nav className="spread mt-lg" style={{ borderTop: "1px solid var(--line)", paddingTop: "1rem" }}>
        {prev ? (
          <Link href={`/c/${id}/lesson/${prev.id}`} className="small">
            ← {prev.title}
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={`/c/${id}/lesson/${next.id}`} className="small">
            {next.title} →
          </Link>
        ) : (
          <span />
        )}
      </nav>
    </article>
  );
}

export default function Page() {
  return (
    <RequireAuth>
      <LessonPage />
    </RequireAuth>
  );
}
