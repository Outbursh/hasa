import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

/** One browser client for the whole app. All authorization is done by RLS in the database. */
export function supabase(): SupabaseClient {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_KEY;
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_KEY");
  }
  client = createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}

/** Turns database / auth error codes into sentences a student or teacher can act on. */
export function friendlyError(err: unknown): string {
  const raw =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err
        ? String((err as { message: unknown }).message)
        : "Something went wrong.";
  const map: Record<string, string> = {
    invalid_code: "That join code doesn't match any open course. Check it with your teacher.",
    join_closed: "This course isn't accepting new students right now. Ask your teacher to open joining.",
    invalid_section: "That section doesn't belong to this course.",
    not_allowed: "You don't have permission to do that.",
    not_authenticated: "Please sign in first.",
    school_required: "Please enter your school.",
    "Invalid login credentials": "Wrong email or password.",
    // migration 0015: new accounts are Google-only (a refused sign-up surfaces as this Supabase message)
    email_signup_closed: "New Hasa accounts use Google. Tap Continue with Google.",
    "Database error saving new user": "New Hasa accounts use Google. Tap Continue with Google.",
    "Failed to fetch": "Can't reach the server. Check your internet connection and try again.",
    quiz_not_available: "This quiz isn't available to you.",
    quiz_not_open_yet: "This quiz hasn't opened yet.",
    quiz_closed: "This quiz has closed.",
    no_attempts_left: "You've used all your attempts for this quiz. Ask your teacher if you need a make-up.",
    no_questions: "This quiz has no active questions in its lesson range yet.",
    lesson_not_in_course: "That lesson isn't part of this course.",
    hasa_courses_grading_ok: "The grading scheme isn't valid: each term's parts must add up to 100%.",
    hasa_questions_shape: "Check the question: multiple choice needs 2–6 choices and a correct one; numeric needs an answer and a tolerance.",
    hasa_quizzes_start_lesson_id_fkey: "This lesson is the start or end of a quiz. Change or delete that quiz first.",
    hasa_quizzes_end_lesson_id_fkey: "This lesson is the start or end of a quiz. Change or delete that quiz first.",
  };
  for (const [k, v] of Object.entries(map)) if (raw.includes(k)) return v;
  if (raw.includes("duplicate key") && raw.includes("hasa_weeks")) return "That week number already exists.";
  if (raw.includes("duplicate key") && raw.includes("hasa_sections")) return "A section with that name already exists.";
  if (raw.includes("row-level security")) return "You don't have permission to do that.";
  return raw;
}

/** Only allow in-app redirects (no open redirects through ?next=). */
export function safeNext(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return fallback;
  return next;
}
