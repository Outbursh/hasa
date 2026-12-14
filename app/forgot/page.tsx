"use client";

import Link from "next/link";
import AuthShell from "@/components/AuthShell";
import { useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import { LIVE_ORIGIN, isUnlistedPreview } from "@/lib/site";

export default function ForgotPage() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase().auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      // a preview copy isn't on Supabase's allowed list (the link would open Chainage), so reset on the live site
      redirectTo: `${isUnlistedPreview() ? LIVE_ORIGIN : window.location.origin}/reset`,
    });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else setSent(true);
  }

  return (
    <AuthShell>
    <div className="card auth-card">
      <h1>Reset your password</h1>
      {sent ? (
        <div className="notice ok">
          If an account exists for {email}, a reset link is on its way. Open it on this device. Check your spam folder if it
          doesn&apos;t arrive in a few minutes.
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {error && <div className="notice bad">{error}</div>}
          <button className="btn btn-accent btn-full" disabled={busy}>
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}
      <p className="small mt">
        <Link href="/login">Back to sign in</Link>
      </p>
    </div>
    </AuthShell>
  );
}
