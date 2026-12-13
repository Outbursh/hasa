"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { RequireAuth, useAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";
import { displayName, type Course, type Profile } from "@/lib/types";
import { confirmDialog } from "@/lib/dialog";

interface Req {
  user_id: string;
  school: string;
  subjects: string | null;
  note: string | null;
  status: "pending" | "approved" | "declined";
  created_at: string;
  decided_at: string | null;
  profile: Pick<Profile, "full_name" | "first_name" | "last_name" | "email"> | null;
}

function Admin() {
  const { profile } = useAuth();
  const [tab, setTab] = useState<"requests" | "users" | "courses">("requests");
  const [reqs, setReqs] = useState<Req[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const [courses, setCourses] = useState<(Course & { owner: Pick<Profile, "full_name" | "first_name" | "last_name" | "email"> | null })[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const sb = supabase();
    const [r, u, c] = await Promise.all([
      sb
        .from("hasa_teacher_requests")
        .select("user_id, school, subjects, note, status, created_at, decided_at, profile:hasa_profiles!hasa_teacher_requests_user_id_fkey(full_name, first_name, last_name, email)")
        .order("created_at", { ascending: false }),
      sb.from("hasa_profiles").select("*").order("created_at", { ascending: false }).limit(1000),
      sb.from("hasa_courses").select("*, owner:hasa_profiles!hasa_courses_owner_id_fkey(full_name, first_name, last_name, email)").order("created_at", { ascending: false }),
    ]);
    const err = r.error || u.error || c.error;
    setError(err ? friendlyError(err) : null);
    setReqs((r.data ?? []) as unknown as Req[]);
    setUsers((u.data ?? []) as Profile[]);
    setCourses((c.data ?? []) as never);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function decide(userId: string, approve: boolean) {
    setBusyId(userId);
    const { error: err } = await supabase().rpc("hasa_decide_teacher", { p_user: userId, p_approve: approve });
    setBusyId(null);
    if (err) return setError(friendlyError(err));
    await load();
  }

  async function setRole(u: Profile, role: "student" | "teacher") {
    if (u.id === profile?.id) return;
    if (!(await confirmDialog(`Change ${displayName(u)} to ${role}?`, { confirmLabel: `Make ${role}` }))) return;
    setBusyId(u.id);
    const { error: err } = await supabase().from("hasa_profiles").update({ platform_role: role }).eq("id", u.id);
    setBusyId(null);
    if (err) return setError(friendlyError(err));
    await load();
  }

  const pending = reqs.filter((r) => r.status === "pending");
  const decided = reqs.filter((r) => r.status !== "pending");
  const filteredUsers = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return users;
    return users.filter((u) => `${displayName(u)} ${u.email ?? ""} ${u.school ?? ""}`.toLowerCase().includes(s));
  }, [users, q]);

  return (
    <div>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>Admin</h1>
        <div className="row">
          <Link className="btn btn-ghost btn-small" href="/admin/reviews">Lesson reviews</Link>
          <Link className="btn btn-ghost btn-small" href="/admin/history">Change log</Link>
        </div>
      </div>
      {error && <div className="notice bad">{error}</div>}
      <div className="tabs">
        <button className={tab === "requests" ? "active" : ""} onClick={() => setTab("requests")}>
          Teacher requests {pending.length > 0 && <span className="pill warn">{pending.length}</span>}
        </button>
        <button className={tab === "users" ? "active" : ""} onClick={() => setTab("users")}>
          Users ({users.length})
        </button>
        <button className={tab === "courses" ? "active" : ""} onClick={() => setTab("courses")}>
          All courses ({courses.length})
        </button>
      </div>

      {loading ? (
        <p className="center-note">Loading…</p>
      ) : tab === "requests" ? (
        <div>
          {pending.length === 0 && <p className="muted">No pending requests.</p>}
          {pending.map((r) => (
            <div key={r.user_id} className="card" style={{ marginBottom: ".8rem" }}>
              <div className="spread">
                <div>
                  <strong>{displayName(r.profile)}</strong> <span className="muted small">{r.profile?.email}</span>
                  <div className="small">
                    {r.school}
                    {r.subjects ? ` · ${r.subjects}` : ""}
                  </div>
                  {r.note && <div className="small muted">&ldquo;{r.note}&rdquo;</div>}
                  <div className="small muted">Requested {new Date(r.created_at).toLocaleString()}</div>
                </div>
                <div className="row">
                  <button className="btn btn-accent btn-small" disabled={busyId === r.user_id} onClick={() => decide(r.user_id, true)}>
                    Approve
                  </button>
                  <button className="btn btn-danger btn-small" disabled={busyId === r.user_id} onClick={() => decide(r.user_id, false)}>
                    Decline
                  </button>
                </div>
              </div>
            </div>
          ))}
          {decided.length > 0 && (
            <>
              <h3 className="mt-lg">Decided</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>School</th>
                      <th>Decision</th>
                      <th>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {decided.map((r) => (
                      <tr key={r.user_id}>
                        <td>{displayName(r.profile)}</td>
                        <td>{r.school}</td>
                        <td>
                          <span className={`pill ${r.status === "approved" ? "on" : "warn"}`}>{r.status}</span>
                        </td>
                        <td className="small muted">{r.decided_at ? new Date(r.decided_at).toLocaleDateString() : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      ) : tab === "users" ? (
        <div>
          <input type="search" placeholder="Search name, email or school" value={q} onChange={(e) => setQ(e.target.value)} />
          <p className="small muted">Accounts appear here after they first sign in to Hasa.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>School</th>
                  <th>Role</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => (
                  <tr key={u.id}>
                    <td>{displayName(u)}</td>
                    <td className="small">{u.email}</td>
                    <td className="small">{u.school}</td>
                    <td>
                      {u.platform_role === "admin" ? (
                        <span className="pill on">admin</span>
                      ) : (
                        <select value={u.platform_role} disabled={busyId === u.id} onChange={(e) => setRole(u, e.target.value as "student" | "teacher")}>
                          <option value="student">student</option>
                          <option value="teacher">teacher</option>
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Course</th>
                <th>Owner</th>
                <th>Term</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link href={`/c/${c.id}`}>
                      {c.code} — {c.title}
                    </Link>
                  </td>
                  <td className="small">{displayName(c.owner)}</td>
                  <td className="small">{c.term}</td>
                  <td>{c.archived ? <span className="pill">archived</span> : <span className="pill on">active</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {courses.length === 0 && <p className="muted">No courses yet.</p>}
        </div>
      )}
    </div>
  );
}

export default function AdminPage() {
  return (
    <RequireAuth role="admin">
      <Admin />
    </RequireAuth>
  );
}
