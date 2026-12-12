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
    "Failed to fetch": "Can't reach the server. Check your internet connection and try again.",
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
