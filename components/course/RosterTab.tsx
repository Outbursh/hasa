"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import { displayName, type Course, type Profile, type Section } from "@/lib/types";
import { confirmDialog } from "@/lib/dialog";

interface Row {
  user_id: string;
  section_id: string | null;
  status: "active" | "dropped";
  joined_at: string;
  profile: Pick<Profile, "full_name" | "first_name" | "last_name" | "email"> | null;
}

function lastFirst(p: Row["profile"]): string {
  if (p?.last_name && p?.first_name) return `${p.last_name}, ${p.first_name}`;
  return displayName(p);
}

function csvCell(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export default function RosterTab({ course }: { course: Course }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sectionFilter, setSectionFilter] = useState("all");
  const [showDropped, setShowDropped] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sb = supabase();
    const [r, s] = await Promise.all([
      sb
        .from("hasa_enrollments")
        .select("user_id, section_id, status, joined_at, profile:hasa_profiles!hasa_enrollments_user_id_fkey(full_name, first_name, last_name, email)")
        .eq("course_id", course.id),
      sb.from("hasa_sections").select("*").eq("course_id", course.id).order("name"),
    ]);
    const err = r.error || s.error;
    setError(err ? friendlyError(err) : null);
    setRows((r.data ?? []) as unknown as Row[]);
    setSections((s.data ?? []) as Section[]);
    setLoading(false);
  }, [course.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function update(row: Row, patch: Partial<Pick<Row, "section_id" | "status">>) {
    setBusyId(row.user_id);
    const { error: err } = await supabase().from("hasa_enrollments").update(patch).eq("course_id", course.id).eq("user_id", row.user_id);
    setBusyId(null);
    if (err) return setError(friendlyError(err));
    setRows((rs) => rs.map((r) => (r.user_id === row.user_id ? { ...r, ...patch } : r)));
  }

  const sectionName = useCallback((id: string | null) => sections.find((s) => s.id === id)?.name ?? "No section", [sections]);

  const visible = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows
      .filter((r) => (showDropped ? true : r.status === "active"))
      .filter((r) => sectionFilter === "all" || (sectionFilter === "none" ? !r.section_id : r.section_id === sectionFilter))
      .filter((r) => !s || `${displayName(r.profile)} ${r.profile?.email ?? ""}`.toLowerCase().includes(s))
      .sort((a, b) => lastFirst(a.profile).localeCompare(lastFirst(b.profile)));
  }, [rows, q, sectionFilter, showDropped]);

  function exportCsv() {
    const lines = [["Last name", "First name", "Email", "Section", "Status", "Joined"].join(",")];
    for (const r of visible) {
      lines.push(
        [r.profile?.last_name ?? "", r.profile?.first_name ?? "", r.profile?.email ?? "", sectionName(r.section_id), r.status, new Date(r.joined_at).toLocaleDateString()]
          .map((v) => csvCell(String(v)))
          .join(","),
      );
    }
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${course.code.replace(/\s+/g, "-")}-roster.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (loading) return <p className="center-note">Loading students…</p>;
  const activeCount = rows.filter((r) => r.status === "active").length;

  return (
    <div>
      {error && <div className="notice bad">{error}</div>}
      <div className="row" style={{ marginBottom: ".8rem" }}>
        <input type="search" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "2 1 220px" }} />
        <select value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)} style={{ flex: "1 1 160px" }} aria-label="Filter by section">
          <option value="all">All sections</option>
          {sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({rows.filter((r) => r.status === "active" && r.section_id === s.id).length})
            </option>
          ))}
          <option value="none">No section</option>
        </select>
        <button className="btn btn-ghost btn-small" onClick={exportCsv} disabled={!visible.length}>
          Download CSV
        </button>
      </div>
      <div className="spread small muted" style={{ marginBottom: ".4rem" }}>
        <span>
          {activeCount} active student{activeCount === 1 ? "" : "s"} · showing {visible.length}
        </span>
        <label className="checkbox">
          <input type="checkbox" checked={showDropped} onChange={(e) => setShowDropped(e.target.checked)} /> Show dropped
        </label>
      </div>
      {!rows.length ? (
        <p className="muted">No students yet. Share the join code from the &ldquo;Sections &amp; joining&rdquo; tab.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Section</th>
                <th>Joined</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.user_id} style={r.status === "dropped" ? { opacity: 0.55 } : undefined}>
                  <td>{lastFirst(r.profile)}</td>
                  <td className="small">{r.profile?.email}</td>
                  <td>
                    <select value={r.section_id ?? ""} disabled={busyId === r.user_id} onChange={(e) => update(r, { section_id: e.target.value || null })} aria-label="Section">
                      <option value="">No section</option>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="small muted">{new Date(r.joined_at).toLocaleDateString()}</td>
                  <td>
                    {r.status === "active" ? (
                      <button
                        className="btn btn-danger btn-small"
                        disabled={busyId === r.user_id}
                        onClick={async () => {
                          if (await confirmDialog(`Drop ${displayName(r.profile)} from this course? You can restore them later.`, { confirmLabel: "Drop" })) update(r, { status: "dropped" });
                        }}
                      >
                        Drop
                      </button>
                    ) : (
                      <button className="btn btn-ghost btn-small" disabled={busyId === r.user_id} onClick={() => update(r, { status: "active" })}>
                        Restore
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
