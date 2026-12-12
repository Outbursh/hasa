"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import { ensureIds, computeTermGrades, computeFinal, round } from "@/lib/grading";
import type { Course, GradebookRow, Grading } from "@/lib/types";

interface Student {
  user_id: string;
  name: string;
  byComp: Map<string, GradebookRow>;
}

const cellKey = (u: string, c: string) => `${u}:${c}`;

export default function GradebookTab({ course }: { course: Course }) {
  const grading: Grading = useMemo(() => ensureIds(course.grading ?? { final_mode: "average", terms: [] }), [course.grading]);
  const [rows, setRows] = useState<GradebookRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null); // "user:component"
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase().rpc("hasa_gradebook", { p_course: course.id });
    setError(err ? friendlyError(err) : null);
    setRows((data ?? []) as GradebookRow[]);
    setLoading(false);
  }, [course.id]);

  useEffect(() => {
    load();
  }, [load]);

  const students: Student[] = useMemo(() => {
    const m = new Map<string, Student>();
    for (const r of rows) {
      let s = m.get(r.user_id);
      if (!s) {
        s = { user_id: r.user_id, name: [r.last_name, r.first_name].filter(Boolean).join(", ") || "(no name)", byComp: new Map() };
        m.set(r.user_id, s);
      }
      s.byComp.set(r.component_id, r);
    }
    return [...m.values()];
  }, [rows]);

  function effMap(s: Student): Record<string, number | null> {
    const o: Record<string, number | null> = {};
    s.byComp.forEach((r, cid) => (o[cid] = r.effective));
    return o;
  }

  async function commit(userId: string, componentId: string) {
    const key = cellKey(userId, componentId);
    const raw = draft.trim();
    setEditing(null);
    const row = students.find((s) => s.user_id === userId)?.byComp.get(componentId);
    const current = row?.manual_score ?? null;
    // nothing typed and nothing stored, or unchanged -> no write
    if (raw === "" && current === null) return;
    const val = raw === "" ? null : Number(raw);
    if (val !== null && (!Number.isFinite(val) || val < 0 || val > 100)) {
      setError("A mark must be a number from 0 to 100.");
      return;
    }
    if (val === current) return;
    setSaving(key);
    setError(null);
    const sb = supabase();
    const res =
      val === null
        ? await sb.from("hasa_grades").delete().match({ course_id: course.id, user_id: userId, component_id: componentId })
        : await sb.from("hasa_grades").upsert({ course_id: course.id, user_id: userId, component_id: componentId, score: val }, { onConflict: "course_id,user_id,component_id" });
    setSaving(null);
    if (res.error) {
      setError(friendlyError(res.error));
      return;
    }
    await load();
  }

  function exportCsv() {
    const head = ["Student"];
    grading.terms.forEach((t) => {
      t.components.forEach((c) => head.push(`${t.name} · ${c.name}`));
      head.push(`${t.name} grade`);
    });
    head.push("Final");
    const lines = [head];
    for (const s of students) {
      const eff = effMap(s);
      const tg = computeTermGrades(grading, eff);
      const line = [s.name];
      grading.terms.forEach((t, ti) => {
        t.components.forEach((c) => {
          const r = c.id ? s.byComp.get(c.id) : undefined;
          line.push(r?.effective != null ? round(r.effective) : "");
        });
        line.push(tg[ti].grade != null ? round(tg[ti].grade as number) : "");
      });
      line.push(computeFinal(grading, tg).grade != null ? round(computeFinal(grading, tg).grade as number) : "");
      lines.push(line);
    }
    const csv = lines.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${course.title.replace(/[^\w -]/g, "")} gradebook.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) return <p className="center-note">Loading gradebook…</p>;
  if (!grading.terms.length) return <p className="muted">Set up a grading scheme first in the Grading tab.</p>;

  return (
    <div className="stack">
      {error && <div className="notice bad">{error}</div>}
      <div className="spread">
        <p className="muted small" style={{ margin: 0 }}>
          Quiz-fed parts fill in from scores automatically (a missed quiz is excused, not counted). Click any cell to type a
          mark by hand — that overrides the quiz average for that part. Clear a cell to remove your mark.
        </p>
        <button className="btn btn-small btn-ghost" onClick={exportCsv} disabled={!students.length}>
          Export CSV
        </button>
      </div>

      {!students.length ? (
        <p className="muted">No students have joined this course yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="gradebook">
            <thead>
              <tr>
                <th rowSpan={2} style={{ textAlign: "left" }}>
                  Student
                </th>
                {grading.terms.map((t) => (
                  <th key={t.id} colSpan={t.components.length + 1} style={{ textAlign: "center" }}>
                    {t.name}
                  </th>
                ))}
                <th rowSpan={2}>Final</th>
              </tr>
              <tr>
                {grading.terms.map((t) =>
                  [
                    ...t.components.map((c) => (
                      <th key={c.id} style={{ fontWeight: 400 }}>
                        {c.name}
                        <span className="muted small"> ({round(c.weight)}%)</span>
                      </th>
                    )),
                    <th key={`${t.id}-g`}>Grade</th>,
                  ]
                )}
              </tr>
            </thead>
            <tbody>
              {students.map((s) => {
                const eff = effMap(s);
                const tg = computeTermGrades(grading, eff);
                const final = computeFinal(grading, tg);
                return (
                  <tr key={s.user_id}>
                    <td style={{ textAlign: "left", whiteSpace: "nowrap" }}>{s.name}</td>
                    {grading.terms.map((t, ti) => [
                      ...t.components.map((c) => {
                        const r = c.id ? s.byComp.get(c.id) : undefined;
                        const key = cellKey(s.user_id, c.id ?? "");
                        const manual = r?.manual_score ?? null;
                        const hasQuiz = (r?.quizzes_total ?? 0) > 0;
                        if (editing === key) {
                          return (
                            <td key={c.id}>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="0.01"
                                autoFocus
                                value={draft}
                                onChange={(e) => setDraft(e.target.value)}
                                onBlur={() => commit(s.user_id, c.id ?? "")}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") commit(s.user_id, c.id ?? "");
                                  if (e.key === "Escape") setEditing(null);
                                }}
                                style={{ width: 64 }}
                                aria-label={`${s.name} ${c.name}`}
                              />
                            </td>
                          );
                        }
                        return (
                          <td
                            key={c.id}
                            onClick={() => {
                              setEditing(key);
                              setDraft(manual != null ? round(manual) : "");
                            }}
                            title={hasQuiz ? `Quiz average over ${r?.quizzes_counted ?? 0} of ${r?.quizzes_total ?? 0} taken${manual != null ? "; overridden by hand" : ""}` : "Click to enter a mark"}
                            style={{ cursor: "pointer", textAlign: "center", background: saving === key ? "var(--line)" : undefined }}
                          >
                            {r?.effective != null ? (
                              <span style={{ fontWeight: manual != null ? 700 : 400 }}>{round(r.effective)}</span>
                            ) : (
                              <span className="muted">—</span>
                            )}
                            {hasQuiz && manual == null && r?.effective != null && <span className="muted small"> q</span>}
                          </td>
                        );
                      }),
                      <td key={`${t.id}-g`} style={{ textAlign: "center", fontWeight: 600 }} title={tg[ti].missing.length ? `Missing: ${tg[ti].missing.join(", ")}` : "All parts entered"}>
                        {tg[ti].grade != null ? round(tg[ti].grade as number) : <span className="muted">—</span>}
                        {tg[ti].missing.length > 0 && tg[ti].grade != null && <span className="muted small"> *</span>}
                      </td>,
                    ])}
                    <td style={{ textAlign: "center", fontWeight: 700 }} title={final.missingTerms.length ? `No marks yet in: ${final.missingTerms.join(", ")}` : "All terms have marks"}>
                      {final.grade != null ? round(final.grade) : <span className="muted">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small" style={{ margin: 0 }}>
        <strong>q</strong> = filled from quiz scores. <strong>*</strong> = term grade is over the parts entered so far (some are
        still empty). Bold = entered by hand.
      </p>
    </div>
  );
}
