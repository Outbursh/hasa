"use client";

// Teacher: review notes on this course's lessons and questions, with replies. Open notes first.

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { friendlyError } from "@/lib/supabase";
import ReviewCard from "@/components/ReviewCard";
import { OPEN_STATUSES, loadReviews, type Review } from "@/lib/reviews";
import type { Course } from "@/lib/types";

export default function ReviewsTab({ course, onChange }: { course: Course; onChange?: () => void }) {
  const { profile } = useAuth();
  const [showClosed, setShowClosed] = useState(false);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const r = await loadReviews({ courseId: course.id, statuses: showClosed ? undefined : OPEN_STATUSES });
    setLoading(false);
    if (r.error) return setError(friendlyError(r.error));
    setError(null);
    setReviews(r.reviews.sort((a, b) => Number(b.hold) - Number(a.hold) || Number(a.status !== "open") - Number(b.status !== "open") || b.updated_at.localeCompare(a.updated_at)));
  }, [course.id, showClosed]);
  useEffect(() => {
    load();
  }, [load]);

  const isReviewer = profile?.platform_role === "admin";
  return (
    <div className="stack">
      <p className="muted small" style={{ margin: 0 }}>
        Hasa reviews new and changed lessons and questions once a day for accuracy and suitability. It never changes your material:
        it leaves a note here. Fix the lesson or question yourself, then reply. A question whose answer key is flagged is kept out of
        quizzes until the reviewer resolves the note.
      </p>
      <label className="checkbox">
        <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show resolved and dismissed notes
      </label>
      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="muted">Loading…</p>
      ) : reviews.length === 0 ? (
        <p className="muted">{showClosed ? "No review notes for this course yet." : "No open review notes. Nice."}</p>
      ) : (
        reviews.map((r) => <ReviewCard key={r.id} review={r} myId={profile?.id} isReviewer={isReviewer} onChanged={() => { load(); onChange?.(); }} />)
      )}
    </div>
  );
}
