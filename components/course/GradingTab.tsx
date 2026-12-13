"use client";

import { useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import { DEFAULT_GRADING, ensureIds, gradingProblems, round } from "@/lib/grading";
import { confirmDialog } from "@/lib/dialog";
import { GRADING_PRESETS, LEVEL_LABEL, type PresetLevel } from "@/lib/gradingPresets";
import GradingView from "@/components/GradingView";
import type { Course, Grading } from "@/lib/types";

const clone = (g: Grading): Grading => JSON.parse(JSON.stringify(g));

export default function GradingTab({ course, onChange }: { course: Course; onChange: () => Promise<void> | void }) {
  const saved = ensureIds(course.grading?.terms?.length ? course.grading : DEFAULT_GRADING);
  const [g, setG] = useState<Grading>(clone(saved));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const problems = gradingProblems(g);
  const dirty = JSON.stringify(g) !== JSON.stringify(saved);

  function patch(fn: (x: Grading) => void) {
    const next = clone(g);
    fn(next);
    setG(next);
    setMsg(null);
  }

  async function save() {
    if (problems.length || busy) return;
    setBusy(true);
    const clean: Grading = ensureIds({
      final_mode: g.final_mode,
      note: (g.note ?? "").trim(),
      terms: g.terms.map((t) => ({
        id: t.id,
        name: t.name.trim(),
        weight: Number(t.weight) || 0,
        components: t.components.map((c) => ({ id: c.id, name: c.name.trim(), weight: Number(c.weight) || 0, ...(c.detail?.trim() ? { detail: c.detail.trim() } : {}) })),
      })),
    });
    const { error } = await supabase().from("hasa_courses").update({ grading: clean }).eq("id", course.id);
    setBusy(false);
    if (error) return setMsg({ ok: false, text: friendlyError(error) });
    setMsg({ ok: true, text: "Grading saved. Lessons with a grading table show the new scheme right away." });
    await onChange();
  }

  function evenTermWeights(x: Grading) {
    const n = x.terms.length;
    const base = Math.floor((100 / n) * 100) / 100;
    x.terms.forEach((t, i) => (t.weight = i === n - 1 ? Math.round((100 - base * (n - 1)) * 100) / 100 : base));
  }

  return (
    <div className="stack">
      <p className="muted small" style={{ margin: 0 }}>
        Set how this course is graded. Any lesson with a <strong>Grading table</strong> block shows this scheme to students.
      </p>
      {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`}>{msg.text}</div>}

      <section className="card">
        <h3>Start from a template</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          Fills in the terms and parts below; you can still change anything before saving. Templates for this course&apos;s level
          ({LEVEL_LABEL[(course.level as PresetLevel) || "college"]}) are listed first.
        </p>
        <div className="row">
          <select
            value=""
            onChange={async (e) => {
              const p = GRADING_PRESETS.find((x) => x.id === e.target.value);
              e.target.value = "";
              if (!p) return;
              const ok = await confirmDialog(
                `Replace the scheme below with "${p.label}" (${p.subjects})? Quizzes and manual marks linked to the current parts will need to be linked again to the new parts. Nothing is saved until you press Save.`,
                { confirmLabel: "Use template" },
              );
              if (ok) {
                setG(p.make());
                setMsg(null);
              }
            }}
          >
            <option value="">Choose a template…</option>
            {[...GRADING_PRESETS]
              .sort((a, b) => Number(b.level === (course.level || "college")) - Number(a.level === (course.level || "college")))
              .map((p) => (
                <option key={p.id} value={p.id}>{p.label} — {p.subjects}</option>
              ))}
          </select>
        </div>
        {(course.level === "jhs" || course.level === "shs") && (
          <p className="small muted">DepEd templates follow DepEd Order No. 015, s. 2026 (three terms; examinations split into two summative tests and a term examination). Check them against your school&apos;s guidance.</p>
        )}
      </section>

      <section className="card">
        <h3>Final grade</h3>
        <div className="row">
          <label className="checkbox">
            <input type="radio" checked={g.final_mode === "average"} onChange={() => patch((x) => (x.final_mode = "average"))} /> Average of the terms
          </label>
          <label className="checkbox">
            <input
              type="radio"
              checked={g.final_mode === "weighted"}
              onChange={() =>
                patch((x) => {
                  x.final_mode = "weighted";
                  if (Math.abs(x.terms.reduce((a, t) => a + (Number(t.weight) || 0), 0) - 100) > 0.01) evenTermWeights(x);
                })
              }
            />{" "}
            Weighted terms (e.g. 30 / 30 / 40)
          </label>
        </div>
      </section>

      {g.terms.map((t, ti) => {
        const sum = t.components.reduce((a, c) => a + (Number(c.weight) || 0), 0);
        return (
          <section key={ti} className="card">
            <div className="spread">
              <div className="row" style={{ flex: "1 1 260px" }}>
                <input type="text" value={t.name} onChange={(e) => patch((x) => (x.terms[ti].name = e.target.value))} aria-label="Term name" style={{ flex: "1 1 160px", fontWeight: 700 }} />
                {g.final_mode === "weighted" && (
                  <label className="row small" style={{ margin: 0, fontWeight: 400 }}>
                    <input type="number" min={0} max={100} step="0.01" value={t.weight} onChange={(e) => patch((x) => (x.terms[ti].weight = Number(e.target.value)))} style={{ width: 90 }} aria-label={`${t.name} weight in final grade`} />% of final
                  </label>
                )}
              </div>
              <div className="row">
                <span className={`pill ${Math.abs(sum - 100) <= 0.01 ? "on" : "warn"}`}>{round(sum)}%</span>
                <button
                  className="btn btn-danger btn-small"
                  disabled={g.terms.length <= 1}
                  onClick={async () => {
                    if (await confirmDialog(`Remove the term "${t.name}" from the scheme?`, { confirmLabel: "Remove term" })) patch((x) => x.terms.splice(ti, 1));
                  }}
                >
                  Remove term
                </button>
              </div>
            </div>
            <div className="table-wrap mt">
              <table>
                <thead>
                  <tr>
                    <th>Part</th>
                    <th>What it includes (optional)</th>
                    <th style={{ width: 110 }}>Weight %</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {t.components.map((c, ci) => (
                    <tr key={ci}>
                      <td>
                        <input type="text" value={c.name} onChange={(e) => patch((x) => (x.terms[ti].components[ci].name = e.target.value))} aria-label="Part name" />
                      </td>
                      <td>
                        <input type="text" value={c.detail ?? ""} onChange={(e) => patch((x) => (x.terms[ti].components[ci].detail = e.target.value))} aria-label="What it includes" />
                      </td>
                      <td>
                        <input type="number" min={0} max={100} step="0.01" value={c.weight} onChange={(e) => patch((x) => (x.terms[ti].components[ci].weight = Number(e.target.value)))} aria-label="Weight" />
                      </td>
                      <td>
                        <button className="icon-btn" aria-label="Remove part" disabled={t.components.length <= 1} onClick={() => patch((x) => x.terms[ti].components.splice(ci, 1))}>
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button className="btn btn-ghost btn-small mt" disabled={t.components.length >= 10} onClick={() => patch((x) => x.terms[ti].components.push({ name: "", weight: 0 }))}>
              + Add part
            </button>
          </section>
        );
      })}

      <div className="row">
        <button
          className="btn btn-ghost btn-small"
          disabled={g.terms.length >= 6}
          onClick={() =>
            patch((x) => {
              x.terms.push({ name: "", weight: 0, components: [{ name: "Weekly assessment", weight: 70 }, { name: "Exam", weight: 30 }] });
              if (x.final_mode === "weighted") evenTermWeights(x);
            })
          }
        >
          + Add term
        </button>
        <button
          className="btn btn-ghost btn-small"
          onClick={async () => {
            if (await confirmDialog("Reset to the default scheme (Prelim, Midterm, End-term; 70% weekly + 30% exam; final = average)? Nothing is saved until you press Save.", { confirmLabel: "Reset" }))
              setG(clone(DEFAULT_GRADING));
          }}
        >
          Reset to default
        </button>
      </div>

      <section className="card">
        <label>Note for students (optional)</label>
        <input type="text" value={g.note ?? ""} placeholder="e.g. Passing grade is 3.0. Late reports lose 10% per day." onChange={(e) => patch((x) => (x.note = e.target.value))} />
      </section>

      {problems.length > 0 && (
        <div className="notice bad">
          {problems.map((p) => (
            <div key={p}>{p}</div>
          ))}
        </div>
      )}
      <div className="row">
        <button className="btn btn-accent" onClick={save} disabled={busy || !!problems.length || !dirty}>
          {busy ? "Saving…" : "Save grading"}
        </button>
        {dirty && <span className="small error">Unsaved changes</span>}
      </div>

      <section className="card">
        <h3>Preview: what students see</h3>
        <GradingView grading={g} />
      </section>
    </div>
  );
}
