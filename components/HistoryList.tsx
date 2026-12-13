"use client";

// Change log (hasa_audit_log, migrations 0008/0009/0010) as plain sentences. Admin sees everything; teachers see their course.
// Entries are written by database triggers and can't be edited or deleted through the app.

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";

interface Entry {
  id: number;
  at: string;
  actor: string | null;
  actor_name: string | null;
  course_id: string | null;
  entity: string;
  entity_id: string | null;
  action: string;
  detail: Record<string, unknown>;
}

type D = Record<string, unknown>;
const s = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

const FIELD: Record<string, string> = {
  title: "title", published: "published", item_count: "number of items", item_seconds: "seconds per item",
  time_limit_minutes: "time limit (min)", max_attempts: "attempts", max_leaves: "allowed leaves", trap_enabled: "AI traps",
  review_released: "review released", opens_at: "opens", closes_at: "closes", start_lesson_id: "start lesson",
  end_lesson_id: "end lesson", term: "term", component_id: "counts toward", join_approval: "join approval",
  join_open: "joining open", join_code: "join code", archived: "archived",
};

function changes(obj: unknown): string {
  if (!obj || typeof obj !== "object") return "";
  return Object.entries(obj as Record<string, { from?: unknown; to?: unknown }>)
    .filter(([k]) => k !== "grading")
    .map(([k, v]) => `${FIELD[k] ?? k}: ${s(v?.from)} → ${s(v?.to)}`)
    .join("; ");
}

export function describe(e: Entry): string {
  const d = e.detail as D;
  switch (e.action) {
    case "join_requested": return `${s(d.student)} asked to join${d.section ? ` (section ${s(d.section)})` : ""}`;
    case "joined": return `${s(d.student)} joined`;
    case "join_accepted": return `Accepted ${s(d.student)}`;
    case "join_declined": return `Declined ${s(d.student)}`;
    case "student_dropped": return `Dropped ${s(d.student)}`;
    case "student_restored": return `Restored ${s(d.student)}`;
    case "section_changed": return `Moved ${s(d.student)} from section ${s(d.from)} to ${s(d.to)}`;
    case "enrollment_removed": return `Removed ${s(d.student)} from the course`;
    case "role_changed": return `Changed ${s(d.user)}'s role: ${s(d.from)} → ${s(d.to)}`;
    case "teacher_request_approved": return `Approved teacher access for ${s(d.user)}${d.school ? ` (${s(d.school)})` : ""}`;
    case "teacher_request_declined": return `Declined teacher access for ${s(d.user)}`;
    case "grading_changed": return "Changed the grading scheme";
    case "course_settings_changed": return `Changed course settings: ${changes(d) || "grading"}${(d as D).grading ? " (and grading)" : ""}`;
    case "course_deleted": return `Deleted course ${s(d.code)} — ${s(d.title)}`;
    case "co_teacher_added": return `Added co-teacher ${s(d.teacher)}`;
    case "co_teacher_removed": return `Removed co-teacher ${s(d.teacher)}`;
    case "quiz_created": return `Created quiz "${s(d.title)}"${d.counts_toward ? ` (counts toward ${s(d.counts_toward)})` : ""}`;
    case "quiz_changed": return `Changed quiz "${s(d.title)}": ${changes(d.changes)}`;
    case "quiz_deleted": return `Deleted quiz "${s(d.title)}"`;
    case "makeup_granted": return `Gave ${s(d.student)} ${s(d.extra_attempts)} make-up attempt(s) for "${s(d.quiz)}"${d.note ? ` — ${s(d.note)}` : ""}`;
    case "makeup_removed": return `Removed a make-up for ${s(d.student)} on "${s(d.quiz)}"`;
    case "question_changed": return `Changed a question's ${["correct", "points", "active"].filter((k) => d[k]).map((k) => (k === "correct" ? "answer key" : k)).join(", ") || "settings"}: "${s(d.prompt)}"`;
    case "question_deleted": return `Deleted question "${s(d.prompt)}"`;
    case "attempt_closed": return `Closed ${s(d.student)}'s attempt ${s(d.attempt)} on "${s(d.quiz)}" (${s(d.reason)}, score ${s(d.score)}/${s(d.total)})`;
    case "score_changed": return `Score changed for ${s(d.student)} on "${s(d.quiz)}": ${s(d.from)} → ${s(d.to)} of ${s(d.total)}`;
    case "grade_entered": return `Entered ${s(d.to)} for ${s(d.student)} in ${s(d.component)}${d.note ? ` — ${s(d.note)}` : ""}`;
    case "grade_changed": return `Changed ${s(d.student)}'s ${s(d.component)}: ${s(d.from)} → ${s(d.to)}${d.note ? ` — ${s(d.note)}` : ""}`;
    case "grade_removed": return `Removed ${s(d.student)}'s mark ${s(d.from)} in ${s(d.component)}`;
    case "review_flagged": return `Review note (${s(d.category)}): ${s(d.summary)} — on "${s(d.item)}"${d.hold ? " — held from quizzes" : ""}`;
    case "review_teacher_replied": return `Teacher replied to a review note on "${s(d.item)}"${d.hold === false ? " and released it" : ""}`;
    case "review_resolved": return `Resolved a review note on "${s(d.item)}"`;
    case "review_dismissed": return `Dismissed a review note on "${s(d.item)}"`;
    case "review_hold_added": return `Held a question from quizzes: "${s(d.item)}"`;
    case "review_hold_released": return `Released a held question: "${s(d.item)}"`;
    case "review_reopened": return `Reopened a review note on "${s(d.item)}"`;
    case "attendance_opened": return `Opened attendance: ${s(d.title)}`;
    case "attendance_marked": return `Marked ${s(d.student)} ${s(d.to)}${d.from ? ` (was ${s(d.from)})` : ""} for ${s(d.session)}`;
    case "checked_out": return `Checked out ${s(d.student)} on "${s(d.quiz)}"`;
    default: return `${e.action.replace(/_/g, " ")}${Object.keys(d).length ? `: ${JSON.stringify(d).slice(0, 160)}` : ""}`;
  }
}

export default function HistoryList({ courseId, showCourse }: { courseId?: string; showCourse?: boolean }) {
  const [rows, setRows] = useState<Entry[]>([]);
  const [codes, setCodes] = useState<Map<string, string>>(new Map());
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(100);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const sb = supabase();
    let query = sb.from("hasa_audit_log").select("*").order("id", { ascending: false }).limit(limit);
    if (courseId) query = query.eq("course_id", courseId);
    const { data, error: err } = await query;
    setLoading(false);
    if (err) return setError(friendlyError(err));
    setError(null);
    const list = (data ?? []) as Entry[];
    setRows(list);
    if (showCourse) {
      const ids = [...new Set(list.map((r) => r.course_id).filter(Boolean))] as string[];
      if (ids.length) {
        const c = await sb.from("hasa_courses").select("id, code").in("id", ids);
        setCodes(new Map(((c.data ?? []) as { id: string; code: string }[]).map((x) => [x.id, x.code])));
      }
    }
  }, [courseId, limit, showCourse]);
  useEffect(() => {
    load();
  }, [load]);

  const term = q.trim().toLowerCase();
  const shown = term ? rows.filter((r) => `${describe(r)} ${r.actor_name ?? ""} ${codes.get(r.course_id ?? "") ?? ""}`.toLowerCase().includes(term)) : rows;

  return (
    <div className="stack">
      <div className="row">
        <input type="search" placeholder="Search the log (name, quiz, action…)" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "1 1 260px" }} />
        <button className="btn btn-ghost btn-small" onClick={load}>Refresh</button>
      </div>
      {error && <p className="error">{error}</p>}
      {loading && !rows.length ? (
        <p className="muted">Loading…</p>
      ) : shown.length === 0 ? (
        <p className="muted">No changes recorded{term ? " that match" : " yet"}.</p>
      ) : (
        <div className="table-wrap">
          <table className="history">
            <thead>
              <tr><th>When</th><th>Who</th>{showCourse && <th>Course</th>}<th>What</th></tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="small nowrap">{new Date(r.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</td>
                  <td className="small">{r.actor ? r.actor_name ?? "Someone" : <span className="muted">Hasa (automatic)</span>}</td>
                  {showCourse && <td className="small">{r.course_id ? <Link href={`/c/${r.course_id}?tab=history`}>{codes.get(r.course_id) ?? "course"}</Link> : <span className="muted">—</span>}</td>}
                  <td>{describe(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length >= limit && <button className="btn btn-ghost btn-small" onClick={() => setLimit((n) => n + 200)}>Show older</button>}
      <p className="hint">The change log is written automatically and can&apos;t be edited or deleted from the app.</p>
    </div>
  );
}
