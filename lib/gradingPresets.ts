// Grading templates a teacher can start from (then adjust). Stored schemes are plain Grading objects; nothing here is enforced.
//
// DepEd (Junior/Senior High): DepEd Order No. 015, s. 2026 on the three-term calendar (DepEd Order No. 009, s. 2026).
// Weights per learning area: Written or Oral Works (WW) / Product or Performance Tasks (PT) / Examinations (EX).
// EX = Summative Test 1 (30% of EX) + Summative Test 2 (30%) + Term Examination (40%), so each test is its own part here,
// which lets a Hasa quiz count toward a specific test. Final grade = average of the three term grades.
// Source check (2026-12-13): the official PDF (deped.gov.ph/wp-content/uploads/DO_s2026_015r.pdf) would not load from here;
// the weights below match several independent summaries of the order (one citing its Table 10 for SHS). Re-check against the
// order when possible. Transmutation (SY 2026-2027 adjusted table) is NOT applied by Hasa; grades shown are initial grades.

import type { Grading } from "./types";
import { DEFAULT_GRADING, ensureIds } from "./grading";

export type PresetLevel = "college" | "jhs" | "shs";

export interface GradingPreset {
  id: string;
  level: PresetLevel;
  label: string;
  subjects: string;
  make: () => Grading;
}

const r = (n: number) => Math.round(n * 100) / 100;

function deped(ww: number, pt: number, ex: number, note: string): Grading {
  const parts = (term: string) => {
    const c = [
      { name: "Written or oral works", weight: ww, detail: "Essays, journals, written reports, structured presentations (3–5 per term)" },
      { name: "Performance tasks", weight: pt, detail: "Products, projects, portfolios, investigations (2–3 per term)" },
    ];
    if (ex > 0) {
      c.push(
        { name: "Summative test 1", weight: r(ex * 0.3), detail: "30% of Examinations" },
        { name: "Summative test 2", weight: r(ex * 0.3), detail: "30% of Examinations" },
        { name: `${term} examination`, weight: r(ex * 0.4), detail: "40% of Examinations" },
      );
    }
    return c.filter((x) => x.weight > 0);
  };
  return ensureIds({
    final_mode: "average",
    note,
    terms: ["Term 1", "Term 2", "Term 3"].map((name, i) => ({ name, weight: i === 2 ? 33.34 : 33.33, components: parts(name) })),
  });
}

const DEPED_NOTE = "Based on DepEd Order No. 015, s. 2026 (three-term calendar). Hasa shows initial grades; apply your school's transmutation if one is in use.";

export const GRADING_PRESETS: GradingPreset[] = [
  { id: "college-module", level: "college", label: "College: Prelim / Midterm / End-term", subjects: "Module style (Hasa's default)", make: () => ensureIds(structuredClone(DEFAULT_GRADING)) },
  { id: "jhs-core", level: "jhs", label: "DepEd Grades 7–10: 20 / 50 / 30", subjects: "English, Filipino, Mathematics, Science, Araling Panlipunan, GMRC / Values Education", make: () => deped(20, 50, 30, DEPED_NOTE) },
  { id: "jhs-tle-mapeh", level: "jhs", label: "DepEd Grades 7–10: 20 / 60 / 20", subjects: "EPP / TLE, MAPEH", make: () => deped(20, 60, 20, DEPED_NOTE) },
  { id: "shs-core", level: "shs", label: "SHS: 20 / 50 / 30", subjects: "Core subjects, other academic electives", make: () => deped(20, 50, 30, DEPED_NOTE) },
  { id: "shs-arts-sports", level: "shs", label: "SHS: 20 / 60 / 20", subjects: "Arts, Sports, and Health and Wellness electives", make: () => deped(20, 60, 20, DEPED_NOTE) },
  { id: "shs-techpro", level: "shs", label: "SHS: 15 / 65 / 20", subjects: "TechPro electives", make: () => deped(15, 65, 20, DEPED_NOTE) },
  { id: "shs-field", level: "shs", label: "SHS: 15 / 70 / 15", subjects: "Field exposure, arts apprenticeship, creative production and innovation", make: () => deped(15, 70, 15, DEPED_NOTE) },
  { id: "shs-research", level: "shs", label: "SHS: 40 / 60, no exams", subjects: "Research electives, design and innovation", make: () => deped(40, 60, 0, DEPED_NOTE) },
  { id: "shs-immersion", level: "shs", label: "SHS: 20 / 80, no exams", subjects: "Work immersion", make: () => deped(20, 80, 0, DEPED_NOTE) },
];

export const LEVEL_LABEL: Record<PresetLevel, string> = { college: "College / University", jhs: "Junior High School", shs: "Senior High School" };
