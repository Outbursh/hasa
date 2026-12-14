"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { RequireAuth, useAuth } from "@/lib/auth";
import { markLessonSeen } from "@/components/WelcomeChecklist";
import { supabase, friendlyError } from "@/lib/supabase";
import LessonBlocks from "@/components/LessonBlocks";
import LessonPractice from "@/components/LessonPractice";
import type { Course, Lesson, Quiz, Week } from "@/lib/types";
import { quizWeek, weekItems } from "@/lib/weekItems";

/** Previous/next stop in the course: a lesson, or a quiz where the teacher placed it in the week. */
type Nav = { href: string; title: string } | null;
type LessonNav = Pick<Lesson, "id" | "title" | "week_id" | "position" | "published">;
type QuizNav = Pick<Quiz, "id" | "title" | "week_id" | "position" | "published" | "created_at" | "start_lesson_id" | "end_lesson_id">;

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
        // Order across the course: by week number, then the week's list (lessons and placed quizzes).
        // Students only get published lessons and quizzes (RLS); teachers see drafts too.
        const [w, all, qz] = await Promise.all([
          sb.from("hasa_weeks").select("*").eq("course_id", id).order("number"),
          sb.from("hasa_lessons").select("id, title, week_id, position, published").eq("course_id", id),
          sb.from("hasa_quizzes").select("id, title, week_id, position, published, created_at, start_lesson_id, end_lesson_id").eq("course_id", id),
        ]);
        if (!active) return;
        const weeks = ((w.data ?? []) as Week[]).filter((x) => teacher || x.published);
        setWeek(((w.data ?? []) as Week[]).find((x) => x.id === les.week_id) ?? null);
        const ls = ((all.data ?? []) as LessonNav[]).filter((x) => teacher || x.published);
        const qs = qz.error
          ? []
          : ((qz.data ?? []) as QuizNav[]).filter((x) => teacher || x.published).map((x) => ({ ...x, week_id: quizWeek(x, ls, weeks) }));
        const seq: Nav[] = weeks.flatMap((wk) =>
          weekItems(
            ls.filter((x) => x.week_id === wk.id),
            qs.filter((x) => x.week_id === wk.id),
          ).map((x) =>
            x.kind === "lesson"
              ? { href: `/c/${id}/lesson/${x.item.id}`, title: x.item.title }
              : { href: teacher ? `/c/${id}/quizzes/${x.item.id}` : `/c/${id}/quiz/${x.item.id}`, title: `Quiz: ${x.item.title}` },
          ),
        );
        const i = seq.findIndex((x) => x?.href === `/c/${id}/lesson/${les.id}`);
        setPrev(i > 0 ? seq[i - 1] : null);
        setNext(i >= 0 && i < seq.length - 1 ? seq[i + 1] : null);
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
      <LessonPractice lessonId={lesson.id} />
      <nav className="spread mt-lg" style={{ borderTop: "1px solid var(--line)", paddingTop: "1rem" }}>
        {prev ? (
          <Link href={prev.href} className="small">
            ← {prev.title}
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={next.href} className="small">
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
