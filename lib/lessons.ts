import { supabase } from "./supabase";
import type { OrderedLesson } from "./types";

/** All lessons of a course in course order: week number, then position (the order quiz ranges use). */
export async function loadOrderedLessons(courseId: string): Promise<{ lessons: OrderedLesson[]; error: unknown }> {
  const sb = supabase();
  const [w, l] = await Promise.all([
    sb.from("hasa_weeks").select("id, number").eq("course_id", courseId),
    sb.from("hasa_lessons").select("id, title, week_id, position, published, created_at").eq("course_id", courseId),
  ]);
  const weekNo = new Map(((w.data ?? []) as { id: string; number: number }[]).map((x) => [x.id, x.number]));
  const lessons = ((l.data ?? []) as (Omit<OrderedLesson, "week_number"> & { created_at: string })[])
    .map((x) => ({ id: x.id, title: x.title, week_id: x.week_id, position: x.position, published: x.published, week_number: weekNo.get(x.week_id) ?? 0, created_at: x.created_at }))
    .sort((a, b) => a.week_number - b.week_number || a.position - b.position || a.created_at.localeCompare(b.created_at))
    .map(({ created_at: _c, ...rest }) => rest);
  return { lessons, error: w.error || l.error };
}

export function lessonLabel(l: OrderedLesson): string {
  return `Week ${l.week_number} · ${l.title}`;
}
