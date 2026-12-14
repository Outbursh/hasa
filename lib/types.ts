export type PlatformRole = "student" | "teacher" | "admin";

export interface Profile {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  school: string | null;
  platform_role: PlatformRole;
  created_at: string;
}

export interface Course {
  id: string;
  owner_id: string;
  code: string;
  title: string;
  term: string | null;
  school: string | null;
  description: string | null;
  join_code: string;
  join_open: boolean;
  archived: boolean;
  created_at: string;
  grading?: Grading;
  join_approval?: boolean;
  level?: "college" | "jhs" | "shs";
  /** picture shown on course cards and the course page (migration 0016); empty = a patterned cover */
  cover_url?: string | null;
}

export interface GradingComponent {
  id?: string;
  name: string;
  weight: number;
  detail?: string;
}
export interface GradingTerm {
  id?: string;
  name: string;
  weight: number;
  components: GradingComponent[];
}
export interface Grading {
  final_mode: "average" | "weighted";
  note?: string;
  terms: GradingTerm[];
}

export interface Question {
  id: string;
  course_id: string;
  lesson_id: string | null;
  kind: "mc" | "numeric" | "written";
  prompt: string;
  choices: string[];
  /** mc: index; numeric: value/tol/unit; written: model answer and rubric (checked overnight, confirmed by the teacher) */
  correct: { index?: number; value?: number; tol?: number; tol_type?: "pct" | "abs"; unit?: string; model?: string; rubric?: string };
  explanation: string | null;
  points: number;
  seconds: number | null;
  active: boolean;
  /** Shown at the end of its lesson as an ungraded practice question (answer revealed after trying). */
  practice?: boolean;
  created_at: string;
}

export interface Quiz {
  id: string;
  course_id: string;
  title: string;
  instructions: string | null;
  start_lesson_id: string;
  end_lesson_id: string;
  term: string | null;
  component_id: string | null;
  item_count: number;
  item_seconds: number;
  time_limit_minutes: number | null;
  max_attempts: number;
  max_leaves: number;
  trap_enabled: boolean;
  review_released: boolean;
  published: boolean;
  opens_at: string | null;
  closes_at: string | null;
  /** Week whose list shows the quiz (set automatically to the week of its last lesson). */
  week_id: string | null;
  /** Place among that week's lessons (same numbers as lesson positions); null = after all of them. */
  position: number | null;
  created_at: string;
}

/** Lessons in course order (week number, then position), the order quiz ranges use. */
export interface OrderedLesson {
  id: string;
  title: string;
  week_id: string;
  week_number: number;
  position: number;
  published: boolean;
}

export interface Section {
  id: string;
  course_id: string;
  name: string;
}

export interface Week {
  id: string;
  course_id: string;
  number: number;
  title: string;
  summary: string | null;
  published: boolean;
}

export interface Lesson {
  id: string;
  week_id: string;
  course_id: string;
  position: number;
  title: string;
  blocks: Block[];
  published: boolean;
  updated_at: string;
}

export type Block =
  | { id: string; type: "heading"; text: string; level: 2 | 3 }
  | { id: string; type: "text"; md: string }
  | { id: string; type: "equation"; latex: string }
  | { id: string; type: "image"; url: string; alt: string; caption: string }
  | { id: string; type: "callout"; tone: "note" | "tip" | "warning"; md: string }
  /** Folded until the student taps it: answers to Test Yourself items, worked solutions. */
  | { id: string; type: "reveal"; label: string; md: string }
  | { id: string; type: "divider" }
  | { id: string; type: "grading" };

export type BlockType = Block["type"];

export function displayName(p: Pick<Profile, "full_name" | "first_name" | "last_name" | "email"> | null | undefined): string {
  if (!p) return "Unknown";
  const joined = [p.first_name, p.last_name].filter(Boolean).join(" ").trim();
  return p.full_name?.trim() || joined || p.email || "Unknown";
}

export function newBlock(type: BlockType): Block {
  const id = Math.random().toString(36).slice(2, 10);
  switch (type) {
    case "heading":
      return { id, type, text: "", level: 2 };
    case "text":
      return { id, type, md: "" };
    case "equation":
      return { id, type, latex: "" };
    case "image":
      return { id, type, url: "", alt: "", caption: "" };
    case "callout":
      return { id, type, tone: "note", md: "" };
    case "reveal":
      return { id, type, label: "", md: "" };
    case "divider":
      return { id, type };
    case "grading":
      return { id, type };
  }
}

/** One row of hasa_gradebook(course): a student's standing in one grading component. */
export interface GradebookRow {
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  component_id: string;
  manual_score: number | null;
  quiz_avg: number | null;
  quizzes_counted: number;
  quizzes_total: number;
  effective: number | null;
}
