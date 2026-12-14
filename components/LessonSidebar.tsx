"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Lesson, Quiz, Week } from "@/lib/types";
import { quizWeek, weekItems } from "@/lib/weekItems";

/** One stop in the course outline: a lesson, or a quiz where the teacher placed it in its week. */
export type OutlineItem = {
  kind: "lesson" | "quiz";
  id: string;
  title: string;
  href: string;
  draft: boolean;
};
export type OutlineWeek = { id: string; number: number; title: string | null; hidden: boolean; items: OutlineItem[] };
export type Outline = { weeks: OutlineWeek[]; teacher: boolean; ready: boolean };

type LessonRow = Pick<Lesson, "id" | "title" | "week_id" | "position" | "published">;
type QuizRow = Pick<Quiz, "id" | "title" | "week_id" | "position" | "published" | "created_at" | "start_lesson_id" | "end_lesson_id">;

const OutlineContext = createContext<Outline>({ weeks: [], teacher: false, ready: false });
export const useOutline = () => useContext(OutlineContext);
export const OutlineProvider = OutlineContext.Provider;

/**
 * Loads the course outline once per course (the lesson layout keeps it while the student moves between lessons).
 * Students only get published weeks, lessons and quizzes (RLS and the filters below); teachers see drafts too.
 */
export function useLoadOutline(courseId: string): Outline {
  const [outline, setOutline] = useState<Outline>({ weeks: [], teacher: false, ready: false });
  useEffect(() => {
    let active = true;
    (async () => {
      const sb = supabase();
      const [t, w, all, qz] = await Promise.all([
        sb.rpc("hasa_is_teacher_of", { p_course: courseId }),
        sb.from("hasa_weeks").select("*").eq("course_id", courseId).order("number"),
        sb.from("hasa_lessons").select("id, title, week_id, position, published").eq("course_id", courseId),
        sb.from("hasa_quizzes").select("id, title, week_id, position, published, created_at, start_lesson_id, end_lesson_id").eq("course_id", courseId),
      ]);
      if (!active) return;
      const teacher = t.data === true;
      const weeks = ((w.data ?? []) as Week[]).filter((x) => teacher || x.published);
      const ls = ((all.data ?? []) as LessonRow[]).filter((x) => teacher || x.published);
      const qs = qz.error
        ? []
        : ((qz.data ?? []) as QuizRow[]).filter((x) => teacher || x.published).map((x) => ({ ...x, week_id: quizWeek(x, ls, weeks) }));
      setOutline({
        teacher,
        ready: true,
        weeks: weeks.map((wk) => ({
          id: wk.id,
          number: wk.number,
          title: wk.title ?? null,
          hidden: !wk.published,
          items: weekItems(
            ls.filter((x) => x.week_id === wk.id),
            qs.filter((x) => x.week_id === wk.id),
          ).map((x) =>
            x.kind === "lesson"
              ? { kind: "lesson" as const, id: x.item.id, title: x.item.title, href: `/c/${courseId}/lesson/${x.item.id}`, draft: !x.item.published }
              : {
                  kind: "quiz" as const,
                  id: x.item.id,
                  title: x.item.title,
                  href: teacher ? `/c/${courseId}/quizzes/${x.item.id}` : `/c/${courseId}/quiz/${x.item.id}`,
                  draft: !x.item.published,
                },
          ),
        })),
      });
    })();
    return () => {
      active = false;
    };
  }, [courseId]);
  return outline;
}

/** Previous and next stops around a lesson, across weeks. */
export function neighbours(outline: Outline, lessonId: string): { prev: OutlineItem | null; next: OutlineItem | null } {
  const seq = outline.weeks.flatMap((w) => w.items);
  const i = seq.findIndex((x) => x.kind === "lesson" && x.id === lessonId);
  return { prev: i > 0 ? seq[i - 1] : null, next: i >= 0 && i < seq.length - 1 ? seq[i + 1] : null };
}

/* Lessons this person has opened in this course, kept in their browser only (a light "done" tick, like Coursera's). */
const openedKey = (uid: string, courseId: string) => `hasa.opened.${uid}.${courseId}`;
export function readOpened(uid: string, courseId: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(openedKey(uid, courseId)) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export function markOpened(uid: string, courseId: string, lessonId: string): string[] {
  const list = readOpened(uid, courseId);
  if (!list.includes(lessonId)) list.push(lessonId);
  try {
    localStorage.setItem(openedKey(uid, courseId), JSON.stringify(list));
  } catch {
    /* storage can be full or blocked; the tick is only a convenience */
  }
  return list;
}

export default function LessonSidebar({
  courseId,
  courseCode,
  courseTitle,
  currentId,
  opened,
  open,
  onClose,
}: {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  currentId: string;
  opened: string[];
  open: boolean;
  onClose: () => void;
}) {
  const outline = useOutline();
  const currentWeek = outline.weeks.find((w) => w.items.some((x) => x.kind === "lesson" && x.id === currentId))?.id;
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const lessons = useMemo(() => outline.weeks.flatMap((w) => w.items.filter((x) => x.kind === "lesson")), [outline]);
  const done = lessons.filter((x) => opened.includes(x.id)).length;
  const pct = lessons.length ? Math.round((done / lessons.length) * 100) : 0;

  // Close the phone drawer with Escape.
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);

  // Keep the current lesson in view inside a long outline.
  useEffect(() => {
    document.querySelector(".ls-item.current")?.scrollIntoView({ block: "nearest" });
  }, [currentId, outline.ready]);

  return (
    <>
      <div className={`ls-scrim${open ? " show" : ""}`} onClick={onClose} aria-hidden />
      <aside className={`lesson-side${open ? " open" : ""}`} aria-label="Lessons in this course">
        <div className="ls-head">
          <Link href={`/c/${courseId}`} className="ls-course">
            <span className="ls-code">{courseCode}</span>
            <span className="ls-title">{courseTitle}</span>
          </Link>
          <button className="ls-close" onClick={onClose} aria-label="Close the lesson list">
            ×
          </button>
        </div>
        {lessons.length > 0 && (
          <div className="ls-progress" title="Lessons you've opened on this device">
            <div className="ls-bar">
              <span style={{ width: `${pct}%` }} />
            </div>
            <div className="ls-count">
              {done} of {lessons.length} lessons opened
            </div>
          </div>
        )}
        {!outline.ready && <div className="ls-loading" aria-hidden><span /><span /><span /><span /></div>}
        <nav className="ls-weeks">
          {outline.weeks.map((w) => {
            const isOpen = shut[w.id] === undefined ? w.id === currentWeek || outline.weeks.length <= 3 : !shut[w.id];
            const wl = w.items.filter((x) => x.kind === "lesson");
            const wd = wl.filter((x) => opened.includes(x.id)).length;
            return (
              <section key={w.id} className={`ls-week${w.id === currentWeek ? " here" : ""}`}>
                <button className="ls-week-head" aria-expanded={isOpen} onClick={() => setShut((s) => ({ ...s, [w.id]: isOpen }))}>
                  <span className="ls-chev" aria-hidden>
                    ▸
                  </span>
                  <span className="ls-week-name">
                    Week {w.number}
                    {w.title ? <small>{w.title}</small> : null}
                  </span>
                  {wl.length > 0 && (
                    <span className={`ls-week-count${wd === wl.length ? " all" : ""}`}>
                      {wd}/{wl.length}
                    </span>
                  )}
                </button>
                {isOpen && (
                  <ol className="ls-items">
                    {w.items.length === 0 && <li className="ls-empty">Nothing here yet</li>}
                    {w.items.map((x) => {
                      const current = x.kind === "lesson" && x.id === currentId;
                      const seen = x.kind === "lesson" && opened.includes(x.id);
                      return (
                        <li key={`${x.kind}-${x.id}`}>
                          <Link
                            href={x.href}
                            className={`ls-item${current ? " current" : ""}${x.kind === "quiz" ? " quiz" : ""}`}
                            aria-current={current ? "page" : undefined}
                            onClick={onClose}
                          >
                            <span className={`ls-mark${seen ? " seen" : ""}`} aria-hidden>
                              {x.kind === "quiz" ? "?" : seen ? "✓" : ""}
                            </span>
                            <span className="ls-name">
                              {x.kind === "quiz" && <small>Quiz</small>}
                              {x.title}
                              {(x.draft || w.hidden) && outline.teacher && <em className="ls-draft">{x.draft ? "draft" : "week hidden"}</em>}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
