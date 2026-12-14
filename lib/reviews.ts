// Daily lesson review: flags on lessons/questions, their threads, and the daily runs. Tables from migration 0010.
// Reading is RLS-limited (admin: everything; teachers: their courses). Writing only through the review RPCs.

import { supabase } from "./supabase";
import { displayName, type Profile } from "./types";

export type ReviewStatus = "open" | "teacher_replied" | "resolved" | "dismissed";

export interface ReviewMessage {
  id: string;
  review_id: string;
  author: string | null;
  kind: "comment" | "fixed" | "disagree" | "decision";
  body: string;
  created_at: string;
}

export interface Review {
  id: string;
  course_id: string;
  lesson_id: string | null;
  question_id: string | null;
  category: string;
  severity: "info" | "warning" | "serious";
  summary: string;
  detail: string | null;
  hold: boolean;
  status: ReviewStatus;
  created_at: string;
  updated_at: string;
  decided_at: string | null;
  created_by: string | null;
  messages: ReviewMessage[];
  // filled in by loadReviews
  courseCode?: string;
  itemLabel?: string;
  itemLessonId?: string | null; // lesson the item lives in (the lesson itself, or the question's lesson)
  /** names of the people in this review (flag creator, thread authors) that the viewer may see (RLS: admin sees everyone) */
  names?: Record<string, string>;
}

export interface ReviewRun {
  id: string;
  started_at: string;
  finished_at: string | null;
  items_checked: number;
  flags_raised: number;
  summary: string | null;
}

export const CATEGORY_LABEL: Record<string, string> = {
  answer_key: "Answer key",
  accuracy: "Accuracy",
  not_taught: "Not taught in the lesson",
  suitability: "Suitability",
  copying: "Copied text",
  format: "Format",
  other: "Other",
};

export const STATUS_LABEL: Record<ReviewStatus, string> = {
  open: "Open",
  teacher_replied: "Teacher replied",
  resolved: "Resolved",
  dismissed: "Dismissed",
};

export const OPEN_STATUSES: ReviewStatus[] = ["open", "teacher_replied"];

export async function loadReviews(opts: { courseId?: string; statuses?: ReviewStatus[]; limit?: number }): Promise<{ reviews: Review[]; error: unknown }> {
  const sb = supabase();
  let q = sb.from("hasa_reviews").select("*, messages:hasa_review_messages(*)").order("updated_at", { ascending: false }).limit(opts.limit ?? 200);
  if (opts.courseId) q = q.eq("course_id", opts.courseId);
  if (opts.statuses?.length) q = q.in("status", opts.statuses);
  const { data, error } = await q;
  if (error) return { reviews: [], error };
  const reviews = (data ?? []) as Review[];
  reviews.forEach((r) => r.messages?.sort((a, b) => a.created_at.localeCompare(b.created_at)));

  const lessonIds = [...new Set(reviews.map((r) => r.lesson_id).filter(Boolean))] as string[];
  const questionIds = [...new Set(reviews.map((r) => r.question_id).filter(Boolean))] as string[];
  const courseIds = [...new Set(reviews.map((r) => r.course_id))];
  const people = [...new Set(reviews.flatMap((r) => [r.created_by, ...(r.messages ?? []).map((m) => m.author)]).filter(Boolean))] as string[];
  const [ls, qs, cs, ps] = await Promise.all([
    lessonIds.length ? sb.from("hasa_lessons").select("id, title").in("id", lessonIds) : Promise.resolve({ data: [] as { id: string; title: string }[] }),
    questionIds.length ? sb.from("hasa_questions").select("id, prompt, lesson_id").in("id", questionIds) : Promise.resolve({ data: [] as { id: string; prompt: string; lesson_id: string | null }[] }),
    courseIds.length ? sb.from("hasa_courses").select("id, code").in("id", courseIds) : Promise.resolve({ data: [] as { id: string; code: string }[] }),
    people.length
      ? sb.from("hasa_profiles").select("id, first_name, last_name, full_name, email").in("id", people)
      : Promise.resolve({ data: [] as Pick<Profile, "id" | "first_name" | "last_name" | "full_name" | "email">[] }),
  ]);
  const names: Record<string, string> = {};
  for (const p of (ps.data ?? []) as Pick<Profile, "id" | "first_name" | "last_name" | "full_name" | "email">[]) names[p.id] = displayName(p);
  const lt = new Map((ls.data ?? []).map((x) => [x.id, x.title]));
  const qt = new Map((qs.data ?? []).map((x) => [x.id, x]));
  const ct = new Map((cs.data ?? []).map((x) => [x.id, x.code]));
  for (const r of reviews) {
    r.names = names;
    r.courseCode = ct.get(r.course_id);
    if (r.lesson_id) {
      r.itemLabel = `Lesson: ${lt.get(r.lesson_id) ?? "(deleted lesson)"}`;
      r.itemLessonId = r.lesson_id;
    } else if (r.question_id) {
      const qq = qt.get(r.question_id);
      r.itemLabel = `Question: ${qq ? qq.prompt.slice(0, 140) + (qq.prompt.length > 140 ? "…" : "") : "(deleted question)"}`;
      r.itemLessonId = qq?.lesson_id ?? null;
    }
  }
  return { reviews, error: null };
}

export async function replyToReview(reviewId: string, kind: "comment" | "fixed" | "disagree", body: string) {
  return supabase().rpc("hasa_review_reply", { p_review: reviewId, p_kind: kind, p_body: body });
}

export async function decideReview(reviewId: string, status: "resolved" | "dismissed" | "open", note: string) {
  return supabase().rpc("hasa_review_decide", { p_review: reviewId, p_status: status, p_note: note });
}
