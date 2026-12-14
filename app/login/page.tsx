"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase, friendlyError, safeNext } from "@/lib/supabase";
import PasswordInput from "@/components/PasswordInput";
import { useAuth } from "@/lib/auth";
import GoogleSignIn from "@/components/GoogleSignIn";
import { LIVE_ORIGIN, isUnlistedPreview } from "@/lib/site";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { loading, session } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [resent, setResent] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && session) router.replace(next);
  }, [loading, session, next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setResent(null);
    const { error: err } = await supabase().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    // email sign-ups must open the link Hasa emailed them before the first sign-in (migration 0015)
    setUnconfirmed(!!err && /not confirmed/i.test(err.message));
    if (err) setError(friendlyError(err));
    else router.replace(next);
  }

  async function resend() {
    if (busy) return;
    setBusy(true);
    const { error: err } = await supabase().auth.resend({
      type: "signup",
      email: email.trim().toLowerCase(),
      options: { emailRedirectTo: `${isUnlistedPreview() ? LIVE_ORIGIN : window.location.origin}/login` },
    });
    setBusy(false);
    setResent(err ? friendlyError(err) : `A new confirmation link is on its way to ${email.trim().toLowerCase()}. Check your spam folder too.`);
  }

  return (
    <div className="narrow card">
      <h1>Sign in</h1>
      <GoogleSignIn next={next} />
      <form onSubmit={submit}>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <div className="notice bad">{error}</div>}
        {unconfirmed && (
          <div className="row" style={{ marginBottom: ".8rem" }}>
            <button type="button" className="btn btn-ghost btn-small" disabled={busy || !email.trim()} onClick={resend}>
              Send the confirmation link again
            </button>
          </div>
        )}
        {resent && <div className="notice info small">{resent}</div>}
        <button className="btn btn-accent btn-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <div className="spread mt small">
        <Link href="/forgot">Forgot password?</Link>
        <Link href={`/signup${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`}>Create an account</Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="center-note">Loading…</div>}>
      <LoginForm />
    </Suspense>
  );
}
