"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { markLessonSeen } from "@/components/WelcomeChecklist";
import { supabase, friendlyError } from "@/lib/supabase";
import LessonBlocks from "@/components/LessonBlocks";
import LessonPractice from "@/components/LessonPractice";
import { neighbours, useOutline } from "@/components/LessonSidebar";
import type { Course, Lesson, Week } from "@/lib/types";

function LessonPage() {
  const { id, lessonId } = useParams<{ id: string; lessonId: string }>();
  const { profile } = useAuth();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [week, setWeek] = useState<Week | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [isTeacher, setIsTeacher] = useState(false);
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
        const w = await sb.from("hasa_weeks").select("*").eq("id", les.week_id).maybeSingle();
        if (!active) return;
        setWeek((w.data as Week | null) ?? null);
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

  const outline = useOutline();
  const { prev, next } = neighbours(outline, lessonId);

  if (loading)
    return (
      <div className="reading skeleton" aria-label="Loading lesson">
        <span className="sk sk-line short" />
        <span className="sk sk-title" />
        <span className="sk sk-line" />
        <span className="sk sk-line" />
        <span className="sk sk-line mid" />
        <span className="sk sk-block" />
      </div>
    );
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
        <nav className="crumbs small" aria-label="Breadcrumb">
          <Link href={`/c/${id}`}>{course?.code ?? "Course"}</Link>
          {week && (
            <>
              <span aria-hidden>›</span>
              <span>Week {week.number}</span>
            </>
          )}
        </nav>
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
      <nav className="lesson-pager" aria-label="Previous and next">
        {prev ? (
          <Link href={prev.href} className="pager-card prev">
            <small>← Previous{prev.kind === "quiz" ? " · Quiz" : ""}</small>
            <span>{prev.title}</span>
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={next.href} className="pager-card next">
            <small>{next.kind === "quiz" ? "Next · Quiz" : "Next"} →</small>
            <span>{next.title}</span>
          </Link>
        ) : outline.ready ? (
          <Link href={`/c/${id}`} className="pager-card next done">
            <small>All caught up</small>
            <span>Back to the course</span>
          </Link>
        ) : (
          <span />
        )}
      </nav>
    </article>
  );
}

export default function Page() {
  // Sign-in is checked by the lesson layout.
  return <LessonPage />;
}
