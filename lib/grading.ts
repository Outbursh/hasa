import type { Grading } from "./types";

/** Same default the database uses (module style, three terms). */
export const DEFAULT_GRADING: Grading = {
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
};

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
