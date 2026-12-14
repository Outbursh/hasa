"use client";

import Link from "next/link";
import CourseCover from "@/components/CourseCover";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { RequireAuth, useAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";
import type { Course } from "@/lib/types";
import ContentTab from "@/components/course/ContentTab";
import RosterTab from "@/components/course/RosterTab";
import SettingsTab from "@/components/course/SettingsTab";
import StudentView from "@/components/course/StudentView";
import QuestionBankTab from "@/components/course/QuestionBankTab";
import QuizzesTab from "@/components/course/QuizzesTab";
import GradingTab from "@/components/course/GradingTab";
import GradebookTab from "@/components/course/GradebookTab";
import ReviewsTab from "@/components/course/ReviewsTab";
import HistoryList from "@/components/HistoryList";

type Tab = "content" | "bank" | "quizzes" | "roster" | "grading" | "gradebook" | "reviews" | "history" | "settings" | "student";
const TABS: { id: Tab; label: string }[] = [
  { id: "content", label: "Weeks & lessons" },
  { id: "bank", label: "Question bank" },
  { id: "quizzes", label: "Quizzes" },
  { id: "roster", label: "Students" },
  { id: "grading", label: "Grading" },
  { id: "gradebook", label: "Gradebook" },
  { id: "reviews", label: "Reviews" },
  { id: "history", label: "History" },
  { id: "settings", label: "Sections & joining" },
  { id: "student", label: "Student view" },
];

function CoursePage() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const { profile } = useAuth();
  const [course, setCourse] = useState<Course | null>(null);
  const [isTeacher, setIsTeacher] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const [openReviews, setOpenReviews] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const initial = (params.get("tab") as Tab) || "content";
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.id === initial) ? initial : "content");

  const load = useCallback(async () => {
    const sb = supabase();
    const [c, t] = await Promise.all([
      sb.from("hasa_courses").select("*").eq("id", id).maybeSingle(),
      sb.rpc("hasa_is_teacher_of", { p_course: id }),
    ]);
    if (c.error) setError(friendlyError(c.error));
    setCourse((c.data as Course | null) ?? null);
    setIsTeacher(t.data === true);
    if (t.data === true) {
      const p = await sb.from("hasa_enrollments").select("user_id", { count: "exact", head: true }).eq("course_id", id).eq("status", "pending");
      setWaiting(p.count ?? 0);
      const rv = await sb.from("hasa_reviews").select("id", { count: "exact", head: true }).eq("course_id", id).in("status", ["open", "teacher_replied"]);
      setOpenReviews(rv.count ?? 0);
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // follow ?tab= when a link inside a tab switches tabs (e.g. a quiz's Settings link in Weeks & lessons)
  useEffect(() => {
    const t = params.get("tab") as Tab | null;
    if (t && TABS.some((x) => x.id === t)) setTab(t);
  }, [params]);

  function choose(t: Tab) {
    setTab(t);
    router.replace(`/c/${id}?tab=${t}`, { scroll: false });
  }

  if (loading) return <div className="center-note">Loading course…</div>;
  if (!course)
    return (
      <div className="narrow card">
        <h1>Course not available</h1>
        <p>{error ?? "This course doesn't exist, or you're not a member of it."}</p>
        <Link className="btn btn-ghost" href="/dashboard">
          Back to my courses
        </Link>
      </div>
    );

  return (
    <div>
      <Link href="/dashboard" className="small">
        ← My courses
      </Link>
      <div className="mt" style={{ marginTop: ".6rem" }}>
        <CourseCover course={course} variant="banner" />
      </div>
      <div className="spread mt" style={{ marginTop: ".8rem" }}>
        <div>
          <span className="course-code">{course.code}</span>
          <h1 style={{ marginTop: ".2rem", marginBottom: ".2rem" }}>{course.title}</h1>
          <p className="muted small" style={{ margin: 0 }}>
            {[course.term, course.school].filter(Boolean).join(" · ")}
          </p>
        </div>
        {course.archived && <span className="pill">Archived</span>}
      </div>

      {isTeacher ? (
        <>
          <div className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} onClick={() => choose(t.id)}>
                {t.label}
                {t.id === "roster" && waiting > 0 && <span className="pill warn" style={{ marginLeft: ".35rem" }}>{waiting}</span>}
                {t.id === "reviews" && openReviews > 0 && <span className="pill warn" style={{ marginLeft: ".35rem" }}>{openReviews}</span>}
              </button>
            ))}
          </div>
          {tab === "content" && <ContentTab course={course} />}
          {tab === "bank" && <QuestionBankTab course={course} />}
          {tab === "quizzes" && <QuizzesTab course={course} />}
          {tab === "roster" && <RosterTab course={course} onChange={load} />}
          {tab === "grading" && <GradingTab course={course} onChange={load} />}
          {tab === "gradebook" && <GradebookTab course={course} />}
          {tab === "reviews" && <ReviewsTab course={course} onChange={load} />}
          {tab === "history" && <HistoryList courseId={course.id} />}
          {tab === "settings" && <SettingsTab course={course} onChange={load} isOwner={course.owner_id === profile?.id || profile?.platform_role === "admin"} />}
          {tab === "student" && (
            <>
              <div className="notice info">This is what students see: only published weeks and lessons.</div>
              <StudentView course={course} previewAsTeacher />
            </>
          )}
        </>
      ) : (
        <div className="mt">
          {course.description && <p>{course.description}</p>}
          <StudentView course={course} />
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div className="center-note">Loading…</div>}>
      <RequireAuth>
        <CoursePage />
      </RequireAuth>
    </Suspense>
  );
}
