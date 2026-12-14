"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { RequireAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";
import { confirmDialog } from "@/lib/dialog";
import { Markdown } from "@/components/LessonBlocks";
import { displayName, type Profile, type Quiz } from "@/lib/types";
import WrittenMarks from "@/components/WrittenMarks";

interface SessionRow {
  id: string;
  user_id: string;
  attempt_no: number;
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  total: number | null;
  leaves: number;
  trap_hits: number;
  finalized_by: string | null;
  cur_index: number;
  items: unknown[];
  /** written answers not yet confirmed (migration 0017; absent before) */
  written_pending?: number;
}
interface Student {
  user_id: string;
  section_id: string | null;
  status: string;
  profile: Pick<Profile, "first_name" | "last_name" | "full_name" | "email"> | null;
}
interface Grant {
  id: string;
  user_id: string;
  extra_attempts: number;
  expires_at: string | null;
  note: string | null;
  created_at: string;
}
interface ReviewItem {
  i: number;
  kind: "mc" | "numeric" | "written";
  prompt: string;
  choices: string[];
  answer: string | null;
  late: boolean;
  correct: boolean;
  points: number;
  key: number | { value?: number; tol?: number; tol_type?: string; unit?: string; model?: string; rubric?: string };
  explanation: string | null;
  trap_hit: boolean;
  status?: "waiting" | "suggested" | "confirmed";
  awarded?: number | null;
  suggested_points?: number | null;
  suggested_reason?: string | null;
  note?: string | null;
}

const reason: Record<string, string> = { completed: "Finished", time: "Time ran out", leave_limit: "Leave limit", teacher: "Ended by teacher" };

function lastFirst(p: Student["profile"]) {
  if (p?.last_name && p?.first_name) return `${p.last_name}, ${p.first_name}`;
  return displayName(p);
}
function mins(a: string, b: string | null) {
  if (!b) return "—";
  const s = Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 1000);
  return `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
}
const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

function Review({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const [data, setData] = useState<{ review: ReviewItem[] | null; score: number; total: number; leaves: number; trap_hits: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    supabase()
      .rpc("hasa_quiz_results", { p_session: sessionId })
      .then(({ data: d, error: e }) => {
        if (e) setError(friendlyError(e));
        else setData(d);
      });
  }, [sessionId]);
  return (
    <div className="card" style={{ borderColor: "var(--teal)", marginTop: ".6rem" }}>
      <div className="spread">
        <h3 style={{ margin: 0 }}>Attempt review</h3>
        <button className="btn btn-ghost btn-small" onClick={onClose}>
          Close
        </button>
      </div>
      {error && <div className="notice bad">{error}</div>}
      {!data && !error && <p className="muted">Loading…</p>}
      {data?.review?.map((r) => (
        <div key={r.i} className="review-item">
          <div className="spread small">
            <strong>Item {r.i + 1}</strong>
            <span>
              {r.trap_hit && <span className="pill warn">AI-trap answer</span>} {r.late && <span className="pill warn">Late</span>}{" "}
              {r.kind === "written" ? (
                <span className={`pill ${r.status === "confirmed" ? (r.awarded ? "on" : "warn") : ""}`}>
                  {r.status === "confirmed" ? `${r.awarded} / ${r.points}` : r.status === "suggested" ? `Suggested ${r.suggested_points} / ${r.points}` : "Waiting"}
                </span>
              ) : (
                <span className={`pill ${r.correct ? "on" : "warn"}`}>{r.correct ? `+${r.points}` : "0"}</span>
              )}
            </span>
          </div>
          <Markdown>{r.prompt}</Markdown>
          {r.kind === "mc" ? (
            <ol type="A" style={{ margin: 0, paddingLeft: "1.4rem" }}>
              {r.choices.map((c, k) => (
                <li key={k} style={{ fontWeight: k === r.key ? 700 : 400, color: k === r.key ? "var(--teal)" : String(k) === r.answer ? "var(--danger)" : undefined }}>
                  {c}
                  {k === r.key ? " ✓" : ""}
                  {String(k) === r.answer && k !== r.key ? " ← answered" : ""}
                </li>
              ))}
              {r.answer == null && <li style={{ listStyle: "none", marginLeft: "-1.4rem" }} className="small muted">No answer</li>}
            </ol>
          ) : r.kind === "written" ? (
            <div className="small written-review">
              <div className="written-mine">{r.answer?.trim() ? r.answer : "No answer"}</div>
              {r.suggested_reason && (
                <p style={{ margin: ".3rem 0 0" }}>
                  <strong>Claude:</strong> {r.suggested_reason}
                </p>
              )}
              {r.note && (
                <p style={{ margin: ".3rem 0 0" }}>
                  <strong>Your note:</strong> {r.note}
                </p>
              )}
            </div>
          ) : (
            <p className="small" style={{ margin: 0 }}>
              Answered <strong>{r.answer ?? "—"}</strong>; key {typeof r.key === "object" && r.key.value != null ? `${r.key.value} ${r.key.unit ?? ""} (± ${r.key.tol}${r.key.tol_type === "abs" ? "" : "%"})` : ""}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function Results() {
  const { id, quizId } = useParams<{ id: string; quizId: string }>();
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [sections, setSections] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [grantFor, setGrantFor] = useState("");
  const [grantHours, setGrantHours] = useState("1");
  const [grantNote, setGrantNote] = useState("");
  const [show, setShow] = useState<"best" | "all">("best");

  const load = useCallback(async () => {
    const sb = supabase();
    await sb.rpc("hasa_quiz_finalize_expired", { p_quiz: quizId });
    const [q, s, e, g, sec] = await Promise.all([
      sb.from("hasa_quizzes").select("*").eq("id", quizId).maybeSingle(),
      sb.from("hasa_quiz_sessions").select("*").eq("quiz_id", quizId).order("started_at"),
      sb.from("hasa_enrollments").select("user_id, section_id, status, profile:hasa_profiles!hasa_enrollments_user_id_fkey(first_name, last_name, full_name, email)").eq("course_id", id),
      sb.from("hasa_quiz_grants").select("*").eq("quiz_id", quizId).order("created_at", { ascending: false }),
      sb.from("hasa_sections").select("id, name").eq("course_id", id),
    ]);
    const err = q.error || s.error || e.error || g.error || sec.error;
    setError(err ? friendlyError(err) : null);
    setQuiz((q.data as Quiz | null) ?? null);
    setSessions((s.data ?? []) as SessionRow[]);
    setStudents((e.data ?? []) as unknown as Student[]);
    setGrants((g.data ?? []) as Grant[]);
    setSections(new Map(((sec.data ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name])));
    setLoading(false);
  }, [id, quizId]);

  useEffect(() => {
    load();
  }, [load]);

  const byUser = useMemo(() => new Map(students.map((s) => [s.user_id, s])), [students]);
  const rows = useMemo(() => {
    const list = [...sessions];
    if (show === "best") {
      const best = new Map<string, SessionRow>();
      for (const s of list) {
        const cur = best.get(s.user_id);
        if (!cur || (s.score ?? -1) > (cur.score ?? -1)) best.set(s.user_id, s);
      }
      return [...best.values()].sort((a, b) => lastFirst(byUser.get(a.user_id)?.profile ?? null).localeCompare(lastFirst(byUser.get(b.user_id)?.profile ?? null)));
    }
    return list.sort((a, b) => lastFirst(byUser.get(a.user_id)?.profile ?? null).localeCompare(lastFirst(byUser.get(b.user_id)?.profile ?? null)) || a.attempt_no - b.attempt_no);
  }, [sessions, show, byUser]);
  const notTaken = students.filter((s) => s.status === "active" && !sessions.some((x) => x.user_id === s.user_id));

  async function grant(e: React.FormEvent) {
    e.preventDefault();
    if (!grantFor) return setError("Choose a student.");
    const hrs = Number(grantHours);
    const { error: err } = await supabase()
      .from("hasa_quiz_grants")
      .insert({ quiz_id: quizId, user_id: grantFor, extra_attempts: 1, expires_at: hrs > 0 ? new Date(Date.now() + hrs * 3600_000).toISOString() : null, note: grantNote.trim() || null });
    if (err) return setError(friendlyError(err));
    setGrantFor("");
    setGrantNote("");
    await load();
  }

  async function revoke(g: Grant) {
    if (!(await confirmDialog("Remove this make-up grant? If the student hasn't used it, they lose the extra attempt.", { confirmLabel: "Remove" }))) return;
    const { error: err } = await supabase().from("hasa_quiz_grants").delete().eq("id", g.id);
    if (err) return setError(friendlyError(err));
    await load();
  }

  function exportCsv() {
    const lines = [["Last name", "First name", "Email", "Section", "Attempt", "Score", "Total", "Percent", "Leaves", "AI-trap hits", "Time (m:ss)", "Ended", "Started"].join(",")];
    for (const s of rows) {
      const st = byUser.get(s.user_id);
      lines.push(
        [
          st?.profile?.last_name ?? "",
          st?.profile?.first_name ?? "",
          st?.profile?.email ?? "",
          sections.get(st?.section_id ?? "") ?? "",
          String(s.attempt_no),
          s.score != null ? String(s.score) : "",
          s.total != null ? String(s.total) : "",
          s.score != null && s.total ? ((s.score / s.total) * 100).toFixed(1) : "",
          String(s.leaves),
          String(s.trap_hits),
          mins(s.started_at, s.submitted_at),
          s.finalized_by ? reason[s.finalized_by] ?? s.finalized_by : "In progress",
          new Date(s.started_at).toLocaleString(),
        ]
          .map(csvCell)
          .join(","),
      );
    }
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${(quiz?.title ?? "quiz").replace(/[^\w-]+/g, "-")}-results.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (loading) return <div className="center-note">Loading results…</div>;
  if (!quiz) return <div className="narrow card">{error ?? "Quiz not found."}</div>;

  const done = rows.filter((r) => r.submitted_at && r.total);
  const avg = done.length ? done.reduce((a, r) => a + (r.score ?? 0) / (r.total ?? 1), 0) / done.length : null;

  return (
    <div>
      <Link href={`/c/${id}?tab=quizzes`} className="small">
        ← Quizzes
      </Link>
      <div className="spread mt">
        <h1 style={{ margin: 0 }}>{quiz.title}: results</h1>
        <button className="btn btn-ghost btn-small" onClick={load}>
          Refresh
        </button>
      </div>
      {error && <div className="notice bad">{error}</div>}
      <div className="row small muted" style={{ margin: ".4rem 0 1rem" }}>
        <span>{new Set(sessions.map((s) => s.user_id)).size} students took it</span>·<span>{notTaken.length} not yet</span>·
        <span>average {avg != null ? `${(avg * 100).toFixed(1)}%` : "—"}</span>·<span>{sessions.filter((s) => s.trap_hits > 0).length} attempts with AI-trap answers</span>
      </div>
      <WrittenMarks courseId={id} quizId={quizId} onChange={load} />
      <div className="row" style={{ marginBottom: ".6rem", marginTop: "1rem" }}>
        <select value={show} onChange={(e) => setShow(e.target.value as typeof show)} style={{ width: "auto" }} aria-label="Which attempts">
          <option value="best">Best attempt per student</option>
          <option value="all">All attempts</option>
        </select>
        <button className="btn btn-ghost btn-small" onClick={exportCsv} disabled={!rows.length}>
          Download CSV
        </button>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Student</th>
              <th>Section</th>
              <th>#</th>
              <th>Score</th>
              <th>Leaves</th>
              <th>AI traps</th>
              <th>Time</th>
              <th>Ended</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const st = byUser.get(s.user_id);
              return (
                <tr key={s.id}>
                  <td>{lastFirst(st?.profile ?? null)}</td>
                  <td className="small">{sections.get(st?.section_id ?? "") ?? ""}</td>
                  <td>{s.attempt_no}</td>
                  <td>
                    {s.submitted_at ? (
                      <>
                        <strong>
                          {s.score}/{s.total}
                        </strong>{" "}
                        <span className="small muted">{s.total ? `${Math.round(((s.score ?? 0) / s.total) * 100)}%` : ""}</span>
                        {!!s.written_pending && (
                          <span className="pill" title="Written answers not yet confirmed count as 0">
                            {s.written_pending} to confirm
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="small muted">
                        in progress ({s.cur_index}/{s.items.length})
                      </span>
                    )}
                  </td>
                  <td>{s.leaves > 0 ? <span className="pill warn">{s.leaves}</span> : 0}</td>
                  <td>{s.trap_hits > 0 ? <span className="pill warn">{s.trap_hits}</span> : 0}</td>
                  <td className="small">{mins(s.started_at, s.submitted_at)}</td>
                  <td className="small">{s.finalized_by ? reason[s.finalized_by] ?? s.finalized_by : "—"}</td>
                  <td>
                    {s.submitted_at && (
                      <button className="btn btn-ghost btn-small" onClick={() => setOpen(open === s.id ? null : s.id)}>
                        Review
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="muted">No attempts yet.</p>}
      </div>
      {open && <Review sessionId={open} onClose={() => setOpen(null)} />}

      {notTaken.length > 0 && (
        <details className="mt">
          <summary className="small">Not taken yet ({notTaken.length})</summary>
          <p className="small">{notTaken.map((s) => lastFirst(s.profile)).join("; ")}</p>
        </details>
      )}

      <section className="card mt-lg">
        <h3>Make-up attempts</h3>
        <p className="small muted">Give one student one extra attempt, for example after an excused absence or a connection problem.</p>
        <form className="row" onSubmit={grant}>
          <select value={grantFor} onChange={(e) => setGrantFor(e.target.value)} style={{ flex: "2 1 220px" }} aria-label="Student">
            <option value="">Choose a student…</option>
            {students
              .filter((s) => s.status === "active")
              .sort((a, b) => lastFirst(a.profile).localeCompare(lastFirst(b.profile)))
              .map((s) => (
                <option key={s.user_id} value={s.user_id}>
                  {lastFirst(s.profile)}
                </option>
              ))}
          </select>
          <select value={grantHours} onChange={(e) => setGrantHours(e.target.value)} style={{ flex: "1 1 150px" }} aria-label="Expires">
            <option value="1">expires in 1 hour</option>
            <option value="24">expires in 1 day</option>
            <option value="168">expires in 1 week</option>
            <option value="0">no expiry</option>
          </select>
          <input type="text" placeholder="Note (optional)" value={grantNote} onChange={(e) => setGrantNote(e.target.value)} style={{ flex: "2 1 200px" }} />
          <button className="btn btn-small">Grant</button>
        </form>
        {grants.length > 0 && (
          <table className="mt">
            <tbody>
              {grants.map((g) => (
                <tr key={g.id}>
                  <td>{lastFirst(byUser.get(g.user_id)?.profile ?? null)}</td>
                  <td className="small">+{g.extra_attempts}</td>
                  <td className="small">{g.expires_at ? (new Date(g.expires_at) < new Date() ? "expired" : `until ${new Date(g.expires_at).toLocaleString()}`) : "no expiry"}</td>
                  <td className="small muted">{g.note}</td>
                  <td>
                    <button className="btn btn-ghost btn-small" onClick={() => revoke(g)}>
                      Remove
                    </button>
                  </td>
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
    <RequireAuth role="teacher">
      <Results />
    </RequireAuth>
  );
}
