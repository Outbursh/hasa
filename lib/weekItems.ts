/** A week's list mixes lessons and quizzes. Shared by the teacher's Weeks tab, the student course page and lesson navigation. */

export type WeekItem<L, Q> = { kind: "lesson"; item: L } | { kind: "quiz"; item: Q };

interface Placed {
  id: string;
  position: number | null;
  created_at?: string;
}

/**
 * Lessons by position; a quiz with a position sits among them (a lesson with the same number comes first);
 * a quiz without one goes after every lesson. Quizzes tie-break by creation time.
 */
export function weekItems<L extends { id: string; position: number }, Q extends Placed>(lessons: L[], quizzes: Q[]): WeekItem<L, Q>[] {
  const key = (x: WeekItem<L, Q>): [number, number, string] =>
    x.kind === "lesson"
      ? [x.item.position, 0, ""]
      : [x.item.position ?? Number.POSITIVE_INFINITY, 1, x.item.created_at ?? x.item.id];
  return [
    ...lessons.map((item) => ({ kind: "lesson" as const, item })),
    ...quizzes.map((item) => ({ kind: "quiz" as const, item })),
  ].sort((a, b) => {
    const [pa, ka, ta] = key(a);
    const [pb, kb, tb] = key(b);
    return pa - pb || ka - kb || ta.localeCompare(tb);
  });
}

/**
 * New positions after a move: every item numbered 0..n-1 in the new order, except a quiz that ends up last,
 * which gets null so it stays last when lessons are added later.
 */
export function renumber<L, Q>(order: WeekItem<L, Q>[]): { kind: "lesson" | "quiz"; item: L | Q; position: number | null }[] {
  return order.map((x, i) => ({ kind: x.kind, item: x.item, position: x.kind === "quiz" && i === order.length - 1 ? null : i }));
}

/**
 * The week a quiz is listed in: its chosen/stored week, or, when empty (quizzes made before migration 0013), the week of
 * whichever of its first and last lessons comes later in course order, the same rule as the database's hasa_quiz_default_week.
 * Returns null when neither lesson is visible (e.g. a student can't see those lessons): the quiz then goes in the top list.
 */
export function quizWeek(
  q: { week_id?: string | null; start_lesson_id?: string; end_lesson_id?: string },
  lessons: { id: string; week_id: string; position: number }[],
  weeks: { id: string; number: number }[],
): string | null {
  if (q.week_id) return q.week_id;
  const num = new Map(weeks.map((w) => [w.id, w.number]));
  const ends = lessons.filter((l) => (l.id === q.start_lesson_id || l.id === q.end_lesson_id) && num.has(l.week_id));
  if (!ends.length) return null;
  ends.sort((a, b) => (num.get(b.week_id) ?? 0) - (num.get(a.week_id) ?? 0) || b.position - a.position);
  return ends[0].week_id;
}
