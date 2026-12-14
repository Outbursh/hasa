"use client";

import { useEffect, useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import { LIVE_ORIGIN, isUnlistedPreview } from "@/lib/site";

/**
 * "Continue with Google". Google checks the password, so Hasa never sees or stores it.
 * After Google, Supabase sends the browser back to /login?next=…; the login page already
 * forwards a signed-in user to `next`, and hasa_ensure_profile() creates the Hasa profile.
 *
 * Needs (Supabase dashboard, not code): Auth → Providers → Google enabled, and
 * Auth → URL Configuration → Redirect URLs containing https://hasa-two.vercel.app/** (and localhost for dev).
 * On a Vercel preview copy the button is replaced by a note (see lib/site.ts): Supabase would send the user to Chainage.
 */
/** divider: show the "or use email" line under the button (only where an email form follows). */
export default function GoogleSignIn({ next, divider = true }: { next: string; divider?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  useEffect(() => setPreview(isUnlistedPreview()), []);

  // A failed Google sign-in comes back as #error=…&error_description=… (or ?error=…). Show it, then clean the address bar.
  useEffect(() => {
    const raw = window.location.hash.startsWith("#") ? window.location.hash.slice(1) : "";
    const hash = new URLSearchParams(raw);
    const query = new URLSearchParams(window.location.search);
    const desc = hash.get("error_description") || query.get("error_description");
    const code = hash.get("error") || query.get("error");
    if (code || desc) {
      setError(`Google sign-in didn't finish: ${(desc || code || "").replace(/\+/g, " ")}`);
      query.delete("error");
      query.delete("error_code");
      query.delete("error_description");
      const qs = query.toString();
      window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
    }
  }, []);

  async function go() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const back = `${window.location.origin}/login${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`;
    const { error: err } = await supabase().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: back, queryParams: { prompt: "select_account" } },
    });
    // On success the browser is already on its way to Google; getting here means it failed.
    if (err) {
      setError(friendlyError(err));
      setBusy(false);
    }
  }

  if (preview)
    return (
      <div className="google-signin">
        <div className="notice info small">
          This is a preview copy of Hasa, so Google sign-in is turned off here (it would send you to Chainage instead). Sign in with
          your email and password below, or use Google on <a href={LIVE_ORIGIN}>hasa-two.vercel.app</a>.
        </div>
      </div>
    );

  return (
    <div className="google-signin">
      <button type="button" className="btn btn-ghost btn-full google-btn" onClick={go} disabled={busy}>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
          <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
          <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
          <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
        </svg>
        {busy ? "Opening Google…" : "Continue with Google"}
      </button>
      {error && <div className="notice bad small mt">{error}</div>}
      {divider && <div className="or-divider"><span>or use email</span></div>}
    </div>
  );
}
