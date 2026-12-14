"use client";

// One review flag with its thread. Teachers reply (comment / fixed / disagree); the reviewer (admin) can also resolve,
// dismiss or reopen. Used by the admin review page and the course Reviews tab.

import Link from "next/link";
import { useState } from "react";
import { friendlyError } from "@/lib/supabase";
import { Markdown } from "@/components/LessonBlocks";
import { CATEGORY_LABEL, STATUS_LABEL, decideReview, replyToReview, type Review } from "@/lib/reviews";

function when(iso: string) {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const KIND_LABEL = { comment: "", fixed: "Fixed", disagree: "Disagrees", decision: "Decision" } as const;

export default function ReviewCard({ review, myId, isReviewer, showCourse, onChanged }: {
  review: Review;
  myId: string | undefined;
  isReviewer: boolean;
  showCourse?: boolean;
  onChanged: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closed = review.status === "resolved" || review.status === "dismissed";

  /** null = the daily review task (Claude); otherwise the person's name when the viewer may see it, else their role */
  function who(author: string | null) {
    if (!author) return "Claude (Hasa daily review)";
    const name = review.names?.[author];
    if (author === myId) return name ? `You (${name})` : "You";
    return name ?? (isReviewer ? "Teacher" : "Reviewer");
  }

  async function run(fn: () => PromiseLike<{ error: unknown }>, clear = true) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: err } = await fn();
    setBusy(false);
    if (err) return setError(friendlyError(err));
    if (clear) setText("");
    onChanged();
  }

  const editHref = review.itemLessonId ? `/c/${review.course_id}/edit/${review.itemLessonId}` : null;

  return (
    <article className={`card review-card sev-${review.severity} ${closed ? "closed" : ""}`}>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <span className={`pill ${review.severity === "serious" ? "warn" : ""}`}>{CATEGORY_LABEL[review.category] ?? review.category}</span>
          {review.hold && !closed && <span className="pill warn">Held from quizzes</span>}
          <span className={`pill ${closed ? "on" : ""}`}>{STATUS_LABEL[review.status]}</span>
          {showCourse && review.courseCode && <Link href={`/c/${review.course_id}?tab=reviews`} className="small">{review.courseCode}</Link>}
        </div>
        <span className="small muted">{when(review.created_at)}</span>
      </div>
      <h3 style={{ margin: ".5rem 0 .2rem" }}>{review.summary}</h3>
      <p className="small muted" style={{ margin: 0 }}>
        Flagged by <b>{who(review.created_by)}</b>, {when(review.created_at)} · {review.itemLabel}
        {review.question_id && <> · <Link href={`/c/${review.course_id}?tab=bank&q=${review.question_id}`}>Open this question</Link></>}
        {editHref && <> · <Link href={editHref}>{review.question_id ? "Open its lesson" : "Open this lesson"}</Link></>}
      </p>
      {review.detail && <div className="review-detail"><Markdown>{review.detail}</Markdown></div>}

      {review.messages.length > 0 && (
        <ol className="thread">
          {review.messages.map((m) => (
            <li key={m.id} className={`msg ${m.kind}`}>
              <div className="small muted">
                <b>{who(m.author)}</b>{KIND_LABEL[m.kind] ? ` · ${KIND_LABEL[m.kind]}` : ""} · {when(m.created_at)}
              </div>
              <Markdown>{m.body}</Markdown>
            </li>
          ))}
        </ol>
      )}

      {!closed && (
        <div className="reply">
          <textarea value={text} maxLength={2000} placeholder={isReviewer ? "Note to the teacher (optional for resolve/dismiss)" : "Reply to the reviewer…"} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            {!isReviewer && (
              <>
                <button className="btn btn-small" disabled={busy || !text.trim()} onClick={() => run(() => replyToReview(review.id, "fixed", text.trim()))}>I fixed it</button>
                <button className="btn btn-ghost btn-small" disabled={busy || !text.trim()} onClick={() => run(() => replyToReview(review.id, "disagree", text.trim()))}>I disagree</button>
              </>
            )}
            <button className="btn btn-ghost btn-small" disabled={busy || !text.trim()} onClick={() => run(() => replyToReview(review.id, "comment", text.trim()))}>Comment</button>
            {isReviewer && (
              <>
                <button className="btn btn-small" disabled={busy} onClick={() => run(() => decideReview(review.id, "resolved", text.trim()))}>Resolve{review.hold ? " (lift hold)" : ""}</button>
                <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => run(() => decideReview(review.id, "dismissed", text.trim()))}>Dismiss</button>
              </>
            )}
          </div>
          {!isReviewer && review.hold && <p className="hint">This question stays out of quizzes until the reviewer resolves the note. Fix the question first, then reply.</p>}
        </div>
      )}
      {closed && isReviewer && (
        <div className="row mt">
          <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => run(() => decideReview(review.id, "open", ""), false)}>Reopen</button>
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </article>
  );
}
