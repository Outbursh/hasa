"use client";

// Admin: daily lesson review queue. Open flags first; teacher replies waiting for a decision are highlighted.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { RequireAuth, useAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";
import ReviewCard from "@/components/ReviewCard";
import { OPEN_STATUSES, loadReviews, type Review, type ReviewRun, type ReviewStatus } from "@/lib/reviews";

type Filter = "waiting" | "open" | "closed" | "all";
const FILTERS: { id: Filter; label: string; statuses?: ReviewStatus[] }[] = [
  { id: "waiting", label: "Teacher replied", statuses: ["teacher_replied"] },
  { id: "open", label: "All open", statuses: OPEN_STATUSES },
  { id: "closed", label: "Closed", statuses: ["resolved", "dismissed"] },
  { id: "all", label: "Everything" },
];

function AdminReviews() {
  const { profile } = useAuth();
  const [filter, setFilter] = useState<Filter>("open");
  const [reviews, setReviews] = useState<Review[]>([]);
  const [runs, setRuns] = useState<ReviewRun[]>([]);
  const [counts, setCounts] = useState<{ open: number; waiting: number; held: number }>({ open: 0, waiting: 0, held: 0 });
  const [course, setCourse] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const f = FILTERS.find((x) => x.id === filter)!;
    const sb = supabase();
    const [r, runRes, openRes] = await Promise.all([
      loadReviews({ statuses: f.statuses, limit: 300 }),
      sb.from("hasa_review_runs").select("*").order("started_at", { ascending: false }).limit(10),
      sb.from("hasa_reviews").select("status, hold").in("status", OPEN_STATUSES),
    ]);
    setLoading(false);
    if (r.error) return setError(friendlyError(r.error));
    setError(null);
    setReviews(r.reviews);
    setRuns((runRes.data as ReviewRun[]) ?? []);
    const open = (openRes.data as { status: string; hold: boolean }[]) ?? [];
    setCounts({ open: open.length, waiting: open.filter((x) => x.status === "teacher_replied").length, held: open.filter((x) => x.hold).length });
  }, [filter]);
  useEffect(() => {
    load();
  }, [load]);

  const courses = useMemo(() => [...new Map(reviews.map((r) => [r.course_id, r.courseCode ?? r.course_id])).entries()], [reviews]);
  const shown = course ? reviews.filter((r) => r.course_id === course) : reviews;
  const sorted = [...shown].sort((a, b) => Number(b.status === "teacher_replied") - Number(a.status === "teacher_replied") || Number(b.hold) - Number(a.hold) || b.updated_at.localeCompare(a.updated_at));

  return (
    <div>
      <p><Link href="/admin">← Admin</Link></p>
      <h1>Lesson reviews</h1>
      <p className="muted">
        Flags from the daily review of new and changed lessons and questions. The review never edits content; teachers fix their own
        material and reply here. Held questions stay out of quizzes until you resolve or dismiss the flag.
      </p>
      <div className="row stats-row">
        <span className="pill">{counts.open} open</span>
        <span className={`pill ${counts.waiting ? "warn" : ""}`}>{counts.waiting} waiting for you</span>
        <span className={`pill ${counts.held ? "warn" : ""}`}>{counts.held} held from quizzes</span>
      </div>

      <div className="tabs" role="tablist">
        {FILTERS.map((f) => (
          <button key={f.id} role="tab" aria-selected={filter === f.id} className={filter === f.id ? "active" : ""} onClick={() => setFilter(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      {courses.length > 1 && (
        <div className="row mt">
          <label className="small" style={{ margin: 0 }}>Course</label>
          <select value={course} onChange={(e) => setCourse(e.target.value)}>
            <option value="">All courses</option>
            {courses.map(([id, code]) => <option key={id} value={id}>{code}</option>)}
          </select>
        </div>
      )}

      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="muted">Loading…</p>
      ) : sorted.length === 0 ? (
        <p className="muted">Nothing here.</p>
      ) : (
        <div className="stack mt">
          {sorted.map((r) => <ReviewCard key={r.id} review={r} myId={profile?.id} isReviewer showCourse onChanged={load} />)}
        </div>
      )}

      <section className="card mt">
        <h2>Recent daily runs</h2>
        {runs.length === 0 ? (
          <p className="muted small">No runs yet. The daily review hasn&apos;t run.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Started</th><th>Checked</th><th>Flags</th><th>Summary</th></tr></thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.started_at).toLocaleString()}{!r.finished_at && <span className="pill warn"> unfinished</span>}</td>
                  <td>{r.items_checked}</td>
                  <td>{r.flags_raised}</td>
                  <td className="small">{r.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <RequireAuth role="admin">
      <AdminReviews />
    </RequireAuth>
  );
}
