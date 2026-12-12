import type { Grading, GradingTerm } from "./types";

/** A short, stable id for a term or component, so quiz links and stored grades survive a rename. */
function newId(prefix: "t" | "c"): string {
  const rand = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "").slice(0, 12) : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

/** Give every term and component a stable id where one is missing, without disturbing the ids already there. */
export function ensureIds(g: Grading): Grading {
  return {
    ...g,
    terms: g.terms.map((t) => ({
      ...t,
      id: t.id || newId("t"),
      components: t.components.map((c) => ({ ...c, id: c.id || newId("c") })),
    })),
  };
}

/** Same default the database uses (module style, three terms), with ids. */
export const DEFAULT_GRADING: Grading = ensureIds({
  final_mode: "average",
  note: "",
  terms: ["Prelim", "Midterm", "End-term"].map((name, i) => ({
    name,
    weight: i === 2 ? 33.34 : 33.33,
    components: [
      { name: "Weekly assessment", weight: 70, detail: "Attendance, quizzes, reports, recitation, board work and seatwork" },
      { name: `${name} exam`, weight: 30 },
    ],
  })),
});

const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;

/** Problems that would make the database refuse the scheme (mirrors hasa_grading_ok). Empty list = fine. */
export function gradingProblems(g: Grading): string[] {
  const out: string[] = [];
  if (!g.terms.length) out.push("Add at least one term.");
  if (g.terms.length > 6) out.push("Use at most 6 terms.");
  g.terms.forEach((t, i) => {
    const label = t.name.trim() || `Term ${i + 1}`;
    if (!t.name.trim()) out.push(`Term ${i + 1} needs a name.`);
    if (!t.components.length) out.push(`${label} needs at least one part.`);
    if (t.components.some((c) => !c.name.trim())) out.push(`Every part of ${label} needs a name.`);
    if (t.components.some((c) => !(c.weight >= 0 && c.weight <= 100))) out.push(`Weights in ${label} must be between 0 and 100.`);
    const sum = t.components.reduce((a, c) => a + (Number(c.weight) || 0), 0);
    if (!near(sum, 100)) out.push(`${label}: parts add up to ${round(sum)}%, not 100%.`);
  });
  if (g.final_mode === "weighted") {
    const sum = g.terms.reduce((a, t) => a + (Number(t.weight) || 0), 0);
    if (!near(sum, 100)) out.push(`Term weights add up to ${round(sum)}%, not 100%.`);
  }
  return out;
}

export function round(n: number, d = 2): string {
  return String(Math.round(n * 10 ** d) / 10 ** d);
}

/** Plain-language formula lines, e.g. "Prelim grade = 0.70 × Weekly assessment + 0.30 × Prelim exam". */
export function gradingFormulas(g: Grading): { term: string; formula: string }[] {
  return g.terms.map((t) => ({
    term: t.name,
    formula: `${t.name} grade = ` + t.components.map((c) => `${round(c.weight / 100, 4)} × ${c.name}`).join(" + "),
  }));
}

export function finalFormula(g: Grading): string {
  if (g.final_mode === "average") return `Final grade = (${g.terms.map((t) => t.name).join(" + ")}) ÷ ${g.terms.length}`;
  return "Final grade = " + g.terms.map((t) => `${round(t.weight / 100, 4)} × ${t.name}`).join(" + ");
}

export interface TermGrade {
  term: GradingTerm;
  grade: number | null; // 0..100, weighted over the components that have a score (renormalised)
  entered: number;      // components with a score
  total: number;        // components in the term
  missing: string[];    // names of components still empty
}

/** Per-term grade from each component's effective score (componentId -> 0..100 or null). Empty components are left out
 *  (excused), so a term shows the grade "so far" and lists what's still missing. */
export function computeTermGrades(g: Grading, effective: Record<string, number | null>): TermGrade[] {
  return g.terms.map((t) => {
    let wsum = 0;
    let acc = 0;
    let entered = 0;
    const missing: string[] = [];
    t.components.forEach((c) => {
      const v = c.id ? effective[c.id] : null;
      if (v === null || v === undefined) {
        missing.push(c.name);
        return;
      }
      acc += (Number(c.weight) || 0) * v;
      wsum += Number(c.weight) || 0;
      entered += 1;
    });
    return { term: t, grade: wsum > 0 ? Math.round((acc / wsum) * 100) / 100 : null, entered, total: t.components.length, missing };
  });
}

/** Final grade from the term grades, over the terms that have one (average, or weighted by term weight). */
export function computeFinal(g: Grading, termGrades: TermGrade[]): { grade: number | null; missingTerms: string[] } {
  const present = termGrades.filter((t) => t.grade !== null);
  const missingTerms = termGrades.filter((t) => t.grade === null).map((t) => t.term.name);
  if (!present.length) return { grade: null, missingTerms };
  if (g.final_mode === "average") {
    const avg = present.reduce((a, t) => a + (t.grade as number), 0) / present.length;
    return { grade: Math.round(avg * 100) / 100, missingTerms };
  }
  let wsum = 0;
  let acc = 0;
  present.forEach((t) => {
    acc += (Number(t.term.weight) || 0) * (t.grade as number);
    wsum += Number(t.term.weight) || 0;
  });
  return { grade: wsum > 0 ? Math.round((acc / wsum) * 100) / 100 : null, missingTerms };
}
