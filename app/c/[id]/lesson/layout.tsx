"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { RequireAuth, useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import LessonSidebar, { OutlineProvider, markOpened, readOpened, useLoadOutline } from "@/components/LessonSidebar";

/**
 * Lessons share this layout, so the outline on the left stays put (and keeps its scroll) while the student
 * moves from lesson to lesson; only the reading column changes. On phones the outline is a drawer.
 */
function LessonShell({ children }: { children: React.ReactNode }) {
  const { id, lessonId } = useParams<{ id: string; lessonId: string }>();
  const { profile } = useAuth();
  const outline = useLoadOutline(id);
  const [course, setCourse] = useState<{ code: string; title: string } | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  const [drawer, setDrawer] = useState(false);
  const close = useCallback(() => setDrawer(false), []);

  useEffect(() => {
    let active = true;
    supabase()
      .from("hasa_courses")
      .select("code, title")
      .eq("id", id)
      .maybeSingle()
      .then(({ data }) => active && setCourse((data as { code: string; title: string } | null) ?? null));
    return () => {
      active = false;
    };
  }, [id]);

  // Tick the lesson once it's open (only lessons in the outline, so a hidden one isn't counted).
  useEffect(() => {
    if (!profile || !outline.ready) return;
    const known = outline.weeks.some((w) => w.items.some((x) => x.kind === "lesson" && x.id === lessonId));
    setOpened(known ? markOpened(profile.id, id, lessonId) : readOpened(profile.id, id));
  }, [profile, id, lessonId, outline]);

  // Don't let the page behind scroll while the phone drawer is open.
  useEffect(() => {
    document.body.classList.toggle("no-scroll", drawer);
    return () => document.body.classList.remove("no-scroll");
  }, [drawer]);

  const here = outline.weeks.find((w) => w.items.some((x) => x.kind === "lesson" && x.id === lessonId));
  const total = outline.weeks.reduce((n, w) => n + w.items.filter((x) => x.kind === "lesson").length, 0);

  return (
    <OutlineProvider value={outline}>
      <div className="lesson-layout">
        <LessonSidebar
          courseId={id}
          courseCode={course?.code ?? ""}
          courseTitle={course?.title ?? ""}
          currentId={lessonId}
          opened={opened}
          open={drawer}
          onClose={close}
        />
        <div className="lesson-main">
          <button className="ls-toggle" onClick={() => setDrawer(true)} aria-expanded={drawer}>
            <span aria-hidden>☰</span> Lessons
            {here ? <small>Week {here.number}</small> : null}
            {total > 0 ? <small>{opened.filter((x) => outline.weeks.some((w) => w.items.some((i) => i.id === x))).length}/{total} opened</small> : null}
          </button>
          {children}
        </div>
      </div>
    </OutlineProvider>
  );
}

export default function LessonLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireAuth>
      <LessonShell>{children}</LessonShell>
    </RequireAuth>
  );
}
