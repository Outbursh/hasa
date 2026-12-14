"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase, friendlyError } from "@/lib/supabase";
import type { Course, Section } from "@/lib/types";
import { confirmDialog, copyText, promptDialog } from "@/lib/dialog";
import { shrinkImage } from "@/lib/image";
import CourseCover from "@/components/CourseCover";

export default function SettingsTab({ course, onChange, isOwner }: { course: Course; onChange: () => Promise<void> | void; isOwner: boolean }) {
  const router = useRouter();
  const [sections, setSections] = useState<Section[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [newSection, setNewSection] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [form, setForm] = useState({
    code: course.code,
    title: course.title,
    term: course.term ?? "",
    school: course.school ?? "",
    description: course.description ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const joinLink = typeof window !== "undefined" ? `${window.location.origin}/join?code=${course.join_code}` : "";

  const loadSections = useCallback(async () => {
    const sb = supabase();
    const [s, e] = await Promise.all([
      sb.from("hasa_sections").select("*").eq("course_id", course.id).order("name"),
      sb.from("hasa_enrollments").select("section_id").eq("course_id", course.id).eq("status", "active"),
    ]);
    if (s.error) setError(friendlyError(s.error));
    setSections((s.data ?? []) as Section[]);
    const c: Record<string, number> = {};
    for (const r of (e.data ?? []) as { section_id: string | null }[]) if (r.section_id) c[r.section_id] = (c[r.section_id] ?? 0) + 1;
    setCounts(c);
  }, [course.id]);

  useEffect(() => {
    loadSections();
  }, [loadSections]);

  /** Course picture: shrink, upload to hasa-media/<course>/cover/, save the public URL on the course. */
  async function uploadCover(original: File) {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    setError(null);
    const file = await shrinkImage(original, 1600);
    if (file.size > 5 * 1024 * 1024) {
      setBusy(false);
      return setError("That picture is over 5 MB even after shrinking. Try a smaller one.");
    }
    const sb = supabase();
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : file.type === "image/gif" ? "gif" : file.type === "image/svg+xml" ? "svg" : "jpg";
    const path = `${course.id}/cover/${Date.now()}.${ext}`;
    const up = await sb.storage.from("hasa-media").upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) {
      setBusy(false);
      return setError(`Upload failed: ${friendlyError(up.error)}`);
    }
    const url = sb.storage.from("hasa-media").getPublicUrl(path).data.publicUrl;
    const { error: err } = await sb.from("hasa_courses").update({ cover_url: url }).eq("id", course.id);
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setMsg("Course picture saved.");
    await onChange();
  }

  async function removeCover() {
    if (!(await confirmDialog("Remove the course picture? The course goes back to its patterned cover.", { confirmLabel: "Remove picture" }))) return;
    if (await act(() => supabase().from("hasa_courses").update({ cover_url: null }).eq("id", course.id), "Course picture removed.")) await onChange();
  }

  async function act(fn: () => PromiseLike<{ error: unknown }>, ok?: string) {
    if (busy) return false;
    setBusy(true);
    setMsg(null);
    const { error: err } = await fn();
    setBusy(false);
    if (err) {
      setError(friendlyError(err));
      return false;
    }
    setError(null);
    if (ok) setMsg(ok);
    return true;
  }

  async function copy(text: string, what: string) {
    if (await copyText(text)) {
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    }
  }

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!form.code.trim() || !form.title.trim()) return setError("Course code and title are required.");
    const ok = await act(
      () =>
        supabase()
          .from("hasa_courses")
          .update({
            code: form.code.trim(),
            title: form.title.trim(),
            term: form.term.trim() || null,
            school: form.school.trim() || null,
            description: form.description.trim() || null,
          })
          .eq("id", course.id),
      "Course details saved.",
    );
    if (ok) await onChange();
  }

  async function addSection(e: React.FormEvent) {
    e.preventDefault();
    const name = newSection.trim();
    if (!name) return;
    const ok = await act(() => supabase().from("hasa_sections").insert({ course_id: course.id, name }));
    if (ok) {
      setNewSection("");
      await loadSections();
    }
  }

  async function renameSection(e: React.FormEvent) {
    e.preventDefault();
    if (!renaming || !renaming.name.trim()) return;
    const ok = await act(() => supabase().from("hasa_sections").update({ name: renaming.name.trim() }).eq("id", renaming.id));
    if (ok) {
      setRenaming(null);
      await loadSections();
    }
  }

  async function deleteSection(s: Section) {
    const n = counts[s.id] ?? 0;
    if (!(await confirmDialog(n ? `Delete section ${s.name}? Its ${n} student(s) stay in the course with no section.` : `Delete section ${s.name}?`, { confirmLabel: "Delete section" }))) return;
    const ok = await act(() => supabase().from("hasa_sections").delete().eq("id", s.id));
    if (ok) await loadSections();
  }

  async function newCode() {
    if (!(await confirmDialog("Make a new join code? The old code and join link stop working; students already enrolled stay enrolled.", { confirmLabel: "New code" }))) return;
    const ok = await act(() => supabase().rpc("hasa_new_join_code", { p_course: course.id }), "New join code created.");
    if (ok) await onChange();
  }

  async function toggleApproval() {
    const ok = await act(() => supabase().from("hasa_courses").update({ join_approval: !(course.join_approval ?? true) }).eq("id", course.id));
    if (ok) await onChange();
  }

  async function setLevel(level: string) {
    const ok = await act(() => supabase().from("hasa_courses").update({ level }).eq("id", course.id), "Level saved. Grading templates for this level are now listed first in the Grading tab.");
    if (ok) await onChange();
  }

  async function toggleJoin() {
    const ok = await act(() => supabase().from("hasa_courses").update({ join_open: !course.join_open }).eq("id", course.id));
    if (ok) await onChange();
  }

  async function toggleArchive() {
    const msgText = course.archived
      ? "Restore this course? It goes back to the active list."
      : "Archive this course? It moves to the archived list and nobody can join with its code. Lessons and students are kept.";
    if (!(await confirmDialog(msgText, { confirmLabel: course.archived ? "Restore" : "Archive" }))) return;
    const ok = await act(() => supabase().from("hasa_courses").update({ archived: !course.archived }).eq("id", course.id));
    if (ok) await onChange();
  }

  async function deleteCourse() {
    const typed = await promptDialog(
      `All weeks, lessons, sections and enrollments are removed. This can't be undone. Archiving is the safer choice.

Type the course code (${course.code}) to confirm.`,
      { title: `Delete ${course.code} permanently?`, placeholder: course.code, confirmLabel: "Delete course", danger: true },
    );
    if (typed === null) return;
    if (typed.trim() !== course.code) return setError("The course code didn't match, so nothing was deleted.");
    const ok = await act(() => supabase().from("hasa_courses").delete().eq("id", course.id));
    if (ok) router.replace("/dashboard");
  }

  return (
    <div className="stack">
      {error && <div className="notice bad">{error}</div>}
      {msg && <div className="notice ok">{msg}</div>}

      <section className="card">
        <div className="spread">
          <h3 style={{ margin: 0 }}>Join code</h3>
          <span className={`pill ${course.join_open && !course.archived ? "on" : "warn"}`}>
            {course.archived ? "Archived — joining off" : course.join_open ? "Joining open" : "Joining closed"}
          </span>
        </div>
        <div className="joincode mt">{course.join_code}</div>
        <p className="small muted" style={{ wordBreak: "break-all" }}>
          {joinLink}
        </p>
        <div className="row">
          <button className="btn btn-small" onClick={() => copy(course.join_code, "code")}>
            {copied === "code" ? "Copied!" : "Copy code"}
          </button>
          <button className="btn btn-ghost btn-small" onClick={() => copy(joinLink, "link")}>
            {copied === "link" ? "Copied!" : "Copy join link"}
          </button>
          <button className="btn btn-ghost btn-small" onClick={toggleJoin} disabled={busy || course.archived}>
            {course.join_open ? "Close joining" : "Open joining"}
          </button>
          <button className="btn btn-ghost btn-small" onClick={newCode} disabled={busy}>
            New code
          </button>
        </div>
        <label className="checkbox mt">
          <input type="checkbox" checked={course.join_approval ?? true} onChange={toggleApproval} disabled={busy} /> I accept each student before they get into the course
        </label>
        <p className="hint" style={{ marginTop: ".2rem" }}>
          {(course.join_approval ?? true)
            ? "Students who use the code wait in the Students tab until you accept them."
            : "Anyone with the code gets in right away."}
        </p>
      </section>

      <section className="card">
        <h3>Level</h3>
        <p className="small muted">Who this course is for. It sets which grading templates come first and how Make with AI writes lessons. Changing it doesn&apos;t change your saved grading.</p>
        <select value={course.level ?? "college"} disabled={busy} onChange={(e) => setLevel(e.target.value)}>
          <option value="college">College / University</option>
          <option value="jhs">Junior High School (Grades 7–10)</option>
          <option value="shs">Senior High School (Grades 11–12)</option>
        </select>
      </section>

      <section className="card">
        <h3>Sections</h3>
        <p className="small muted">Students pick their section when they join. If a course has sections, choosing one is required.</p>
        {sections.length === 0 && <p className="muted small">No sections yet.</p>}
        {sections.map((s) => (
          <div key={s.id} className="lesson-row" style={{ padding: ".5rem 0" }}>
            {renaming?.id === s.id ? (
              <form className="row" onSubmit={renameSection} style={{ flex: 1 }}>
                <input type="text" value={renaming.name} onChange={(e) => setRenaming({ id: s.id, name: e.target.value })} style={{ flex: "1 1 160px" }} autoFocus />
                <button className="btn btn-small" disabled={busy}>
                  Save
                </button>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setRenaming(null)}>
                  Cancel
                </button>
              </form>
            ) : (
              <>
                <span>
                  <strong>{s.name}</strong> <span className="small muted">· {counts[s.id] ?? 0} student(s)</span>
                </span>
                <div className="row">
                  <button className="btn btn-ghost btn-small" onClick={() => setRenaming({ id: s.id, name: s.name })}>
                    Rename
                  </button>
                  <button className="btn btn-danger btn-small" disabled={busy} onClick={() => deleteSection(s)}>
                    Delete
                  </button>
                </div>
              </>
            )}
          </div>
        ))}
        <form className="row mt" onSubmit={addSection}>
          <input type="text" placeholder="e.g. BSME 2-D" value={newSection} onChange={(e) => setNewSection(e.target.value)} style={{ flex: "1 1 200px" }} />
          <button className="btn btn-small" disabled={busy || !newSection.trim()}>
            Add section
          </button>
        </form>
      </section>

      <section className="card">
        <h3>Course picture</h3>
        <p className="small muted">Shown on the course card in everyone&apos;s Courses page and at the top of the course. A wide picture works best (about 2:1). Without one, the course gets a patterned cover with its code.</p>
        <div style={{ maxWidth: 420 }}>
          <CourseCover course={course} />
        </div>
        <div className="row mt" style={{ marginTop: ".7rem" }}>
          <label className="btn btn-small" style={{ margin: 0 }}>
            {busy ? "Saving…" : course.cover_url ? "Replace picture" : "Upload picture"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              hidden
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) uploadCover(f);
              }}
            />
          </label>
          {course.cover_url && (
            <button type="button" className="btn btn-ghost btn-small" disabled={busy} onClick={removeCover}>
              Remove picture
            </button>
          )}
        </div>
      </section>

      <form className="card" onSubmit={saveDetails}>
        <h3>Course details</h3>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="field" style={{ flex: "1 1 140px" }}>
            <label>Course code</label>
            <input type="text" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          </div>
          <div className="field" style={{ flex: "3 1 260px" }}>
            <label>Title</label>
            <input type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
        </div>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="field" style={{ flex: "1 1 180px" }}>
            <label>Term</label>
            <input type="text" value={form.term} onChange={(e) => setForm({ ...form, term: e.target.value })} />
          </div>
          <div className="field" style={{ flex: "2 1 220px" }}>
            <label>School</label>
            <input type="text" value={form.school} onChange={(e) => setForm({ ...form, school: e.target.value })} />
          </div>
        </div>
        <div className="field">
          <label>Description</label>
          <input type="text" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <button className="btn btn-small" disabled={busy}>
          Save details
        </button>
      </form>

      <section className="card">
        <h3>End of term</h3>
        <p className="small muted">Archive the course when the term ends. Everything is kept and you can restore it any time.</p>
        <div className="row">
          <button className="btn btn-ghost btn-small" onClick={toggleArchive} disabled={busy}>
            {course.archived ? "Restore course" : "Archive course"}
          </button>
          {isOwner && (
            <button className="btn btn-danger btn-small" onClick={deleteCourse} disabled={busy}>
              Delete permanently…
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
