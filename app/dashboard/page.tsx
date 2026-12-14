"use client";

import Link from "next/link";
import CourseCover from "@/components/CourseCover";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RequireAuth, useAuth } from "@/lib/auth";
import { GRADING_PRESETS } from "@/lib/gradingPresets";
import { supabase, friendlyError } from "@/lib/supabase";
import type { Course } from "@/lib/types";
import WelcomeChecklist from "@/components/WelcomeChecklist";

interface Enrolled {
  section_id: string | null;
  course: Course | null;
}
interface JoinRequest {
  course_id: string;
  code: string;
  title: string;
  teacher: string | null;
  section: string | null;
  status: "pending" | "declined";
  requested_at: string;
}
interface TeacherRequest {
  status: "pending" | "approved" | "declined";
  school: string;
  created_at: string;
}

function CourseCard({ c, badge, waiting = 0 }: { c: Course; badge?: string; waiting?: number }) {
  return (
    <Link className="card course-card" href={`/c/${c.id}`}>
      <CourseCover course={c} />
      <div className="spread">
        <span className="course-code">{c.code}</span>
        <span className="row" style={{ gap: ".3rem" }}>
          {waiting > 0 && <span className="pill warn">{waiting} waiting</span>}
          {c.archived ? <span className="pill">Archived</span> : badge ? <span className="pill on">{badge}</span> : null}
        </span>
      </div>
      <h3 className="mt" style={{ marginTop: ".4rem" }}>
        {c.title}
      </h3>
      <p className="muted small" style={{ margin: 0 }}>
        {[c.term, c.school].filter(Boolean).join(" · ") || " "}
      </p>
    </Link>
  );
}

function Dashboard() {
  const { profile, refreshProfile } = useAuth();
  const router = useRouter();
  const me = profile!;
  const canTeach = me.platform_role !== "student";
  const [teaching, setTeaching] = useState<Course[]>([]);
  const [enrolled, setEnrolled] = useState<Course[]>([]);
  const [request, setRequest] = useState<TeacherRequest | null>(null);
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([]);
  const [waitingBy, setWaitingBy] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [code, setCode] = useState("");

  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ code: "", title: "", term: "", school: me.school ?? "", description: "", level: "college" as "college" | "jhs" | "shs" });
  const [busy, setBusy] = useState(false);

  const [reqForm, setReqForm] = useState({ school: me.school ?? "", subjects: "", note: "" });
  const [reqOpen, setReqOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const sb = supabase();
    const [staff, owned, enr, treq, jr] = await Promise.all([
      sb.from("hasa_course_staff").select("course:hasa_courses(*)").eq("user_id", me.id),
      sb.from("hasa_courses").select("*").eq("owner_id", me.id).order("created_at", { ascending: false }),
      sb.from("hasa_enrollments").select("section_id, course:hasa_courses(*)").eq("user_id", me.id).eq("status", "active"),
      sb.from("hasa_teacher_requests").select("status, school, created_at").eq("user_id", me.id).maybeSingle(),
      sb.rpc("hasa_my_join_requests"),
    ]);
    setJoinRequests(((jr.data as JoinRequest[] | null) ?? []) as JoinRequest[]);
    const err = staff.error || owned.error || enr.error || treq.error;
    if (err) setError(friendlyError(err));
    const t = new Map<string, Course>();
    for (const c of (owned.data ?? []) as Course[]) t.set(c.id, c);
    for (const row of (staff.data ?? []) as unknown as { course: Course | null }[]) if (row.course) t.set(row.course.id, row.course);
    setTeaching([...t.values()]);
    if (t.size) {
      const p = await sb.from("hasa_enrollments").select("course_id").eq("status", "pending").in("course_id", [...t.keys()]);
      const m = new Map<string, number>();
      for (const r of (p.data ?? []) as { course_id: string }[]) m.set(r.course_id, (m.get(r.course_id) ?? 0) + 1);
      setWaitingBy(m);
    }
    setEnrolled(((enr.data ?? []) as unknown as Enrolled[]).map((r) => r.course).filter((c): c is Course => !!c));
    setRequest((treq.data as TeacherRequest | null) ?? null);
    setLoading(false);
  }, [me.id]);

  useEffect(() => {
    load();
  }, [load]);

  // A pending request that an admin approved: refresh the role so the teacher tools appear.
  useEffect(() => {
    if (request?.status === "approved" && me.platform_role === "student") refreshProfile();
  }, [request, me.platform_role, refreshProfile]);

  async function createCourse(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!form.code.trim() || !form.title.trim()) return setError("Course code and title are required.");
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase()
      .from("hasa_courses")
      .insert({
        code: form.code.trim(),
        title: form.title.trim(),
        term: form.term.trim() || null,
        school: form.school.trim() || null,
        description: form.description.trim() || null,
        level: form.level,
        // High school courses start on the DepEd core template (three terms); college keeps the database default.
        ...(form.level !== "college" ? { grading: GRADING_PRESETS.find((p) => p.id === (form.level === "jhs" ? "jhs-core" : "shs-core"))!.make() } : {}),
      })
      .select("id")
      .single();
    setBusy(false);
    if (err) return setError(friendlyError(err));
    router.push(`/c/${data!.id}?tab=settings`);
  }

  async function sendRequest(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase().rpc("hasa_request_teacher", {
      p_school: reqForm.school,
      p_subjects: reqForm.subjects.trim() || null,
      p_note: reqForm.note.trim() || null,
    });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setReqOpen(false);
    await load();
  }

  const visibleTeaching = teaching.filter((c) => showArchived || !c.archived);
  const visibleEnrolled = enrolled.filter((c) => showArchived || !c.archived);
  const archivedCount = teaching.filter((c) => c.archived).length + enrolled.filter((c) => c.archived).length;

  return (
    <div>
      <div className="spread">
        <h1 style={{ marginBottom: 0 }}>Hi, {me.first_name || me.full_name?.split(" ")[0] || "there"}</h1>
        <span className="pill">{me.platform_role}</span>
      </div>
      {error && <div className="notice bad">{error}</div>}

      {!loading && <WelcomeChecklist me={me} teachingCount={teaching.length} enrolledCount={enrolled.length} />}

      <section className="card mt">
        <h2>Join a course</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const c = code.trim().toUpperCase();
            if (c) router.push(`/join?code=${encodeURIComponent(c)}`);
          }}
        >
          <input
            type="text"
            placeholder="Join code, e.g. K7Q2XA"
            value={code}
            maxLength={12}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            style={{ flex: "1 1 200px", letterSpacing: ".1em", fontWeight: 700 }}
            aria-label="Join code"
          />
          <button className="btn btn-accent">Continue</button>
        </form>
      </section>

      {loading ? (
        <p className="center-note">Loading your courses…</p>
      ) : (
        <>
          {canTeach && (
            <section className="mt-lg">
              <div className="spread">
                <h2 style={{ margin: 0 }}>Teaching</h2>
                <button className="btn btn-small" onClick={() => setCreating((v) => !v)}>
                  {creating ? "Cancel" : "+ New course"}
                </button>
              </div>
              {creating && (
                <form className="card mt" onSubmit={createCourse}>
                  <div className="row" style={{ alignItems: "flex-start" }}>
                    <div className="field" style={{ flex: "1 1 140px" }}>
                      <label>Course code</label>
                      <input type="text" placeholder="CE 212" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required />
                    </div>
                    <div className="field" style={{ flex: "3 1 260px" }}>
                      <label>Title</label>
                      <input type="text" placeholder="Elementary Surveying" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
                    </div>
                  </div>
                  <div className="row" style={{ alignItems: "flex-start" }}>
                    <div className="field" style={{ flex: "1 1 180px" }}>
                      <label>Term</label>
                      <input type="text" placeholder="2nd Sem AY 2026–2027" value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} />
                    </div>
                    <div className="field" style={{ flex: "2 1 220px" }}>
                      <label>School</label>
                      <input type="text" placeholder="TUP Visayas" value={form.school} onChange={(e) => setForm({ ...form, school: e.target.value })} />
                    </div>
                  </div>
                  <div className="field">
                    <label>Level</label>
                    <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value as typeof form.level })}>
                      <option value="college">College / University</option>
                      <option value="jhs">Junior High School (Grades 7–10)</option>
                      <option value="shs">Senior High School (Grades 11–12)</option>
                    </select>
                    {form.level !== "college" && <p className="hint">Starts with DepEd&apos;s three-term grading (DepEd Order 15, s. 2026). You can change it in the Grading tab.</p>}
                  </div>
                  <div className="field">
                    <label>Short description (optional)</label>
                    <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                  </div>
                  <button className="btn btn-accent" disabled={busy}>
                    {busy ? "Creating…" : "Create course"}
                  </button>
                  <p className="hint">You&apos;ll get a join code right away. Add sections next.</p>
                </form>
              )}
              {visibleTeaching.length ? (
                <div className="grid mt">
                  {visibleTeaching.map((c) => (
                    <CourseCard key={c.id} c={c} badge={c.owner_id === me.id ? "Owner" : "Co-teacher"} waiting={waitingBy.get(c.id) ?? 0} />
                  ))}
                </div>
              ) : (
                !creating && <p className="muted mt">No courses yet. Create your first one.</p>
              )}
            </section>
          )}

          {joinRequests.length > 0 && (
            <section className="mt-lg">
              <h2>Join requests</h2>
              {joinRequests.map((r) => (
                <div key={r.course_id} className="card" style={{ marginBottom: ".6rem" }}>
                  <div className="spread">
                    <div>
                      <span className="course-code">{r.code}</span>
                      <div style={{ fontWeight: 700 }}>{r.title}</div>
                      <div className="small muted">{[r.teacher, r.section].filter(Boolean).join(" · ")}</div>
                    </div>
                    <span className={`pill ${r.status === "pending" ? "warn" : ""}`}>{r.status === "pending" ? "Waiting for your teacher" : "Not accepted"}</span>
                  </div>
                  {r.status === "declined" && <p className="small muted" style={{ margin: ".4rem 0 0" }}>Your teacher didn&apos;t accept this request. If that&apos;s a mistake, ask them, then join again with the code.</p>}
                </div>
              ))}
            </section>
          )}

          <section className="mt-lg">
            <h2>{canTeach ? "Enrolled" : "My courses"}</h2>
            {visibleEnrolled.length ? (
              <div className="grid">
                {visibleEnrolled.map((c) => (
                  <CourseCard key={c.id} c={c} />
                ))}
              </div>
            ) : (
              <p className="muted">{canTeach ? "You're not enrolled in any course as a student." : "You haven't joined a course yet. Enter the code your teacher gave you above."}</p>
            )}
          </section>

          {archivedCount > 0 && (
            <label className="checkbox mt small">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived courses ({archivedCount})
            </label>
          )}

          {!canTeach && (
            <section className="card mt-lg">
              <h3>Are you a teacher?</h3>
              {request?.status === "pending" ? (
                <p className="muted" style={{ margin: 0 }}>
                  Your request for teacher access ({request.school}) is waiting for approval.
                </p>
              ) : request?.status === "declined" && !reqOpen ? (
                <div>
                  <p className="muted">Your last request wasn&apos;t approved. You can send it again with more details.</p>
                  <button className="btn btn-ghost btn-small" onClick={() => setReqOpen(true)}>
                    Request again
                  </button>
                </div>
              ) : !reqOpen ? (
                <div>
                  <p className="muted">Request teacher access to create courses for your classes.</p>
                  <button className="btn btn-ghost btn-small" onClick={() => setReqOpen(true)}>
                    Request teacher access
                  </button>
                </div>
              ) : (
                <form onSubmit={sendRequest}>
                  <div className="field">
                    <label>School</label>
                    <input type="text" required value={reqForm.school} onChange={(e) => setReqForm({ ...reqForm, school: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>Subjects you teach</label>
                    <input type="text" value={reqForm.subjects} onChange={(e) => setReqForm({ ...reqForm, subjects: e.target.value })} />
                  </div>
                  <div className="field">
                    <label>Note for the administrator (optional)</label>
                    <input type="text" value={reqForm.note} onChange={(e) => setReqForm({ ...reqForm, note: e.target.value })} />
                  </div>
                  <div className="row">
                    <button className="btn btn-accent" disabled={busy}>
                      {busy ? "Sending…" : "Send request"}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setReqOpen(false)}>
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <RequireAuth>
      <Dashboard />
    </RequireAuth>
  );
}
