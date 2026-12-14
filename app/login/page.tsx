"use client";

import Link from "next/link";
import AuthShell from "@/components/AuthShell";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase, friendlyError, safeNext } from "@/lib/supabase";
import PasswordInput from "@/components/PasswordInput";
import { useAuth } from "@/lib/auth";
import GoogleSignIn from "@/components/GoogleSignIn";
import { isUnlistedPreview } from "@/lib/site";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { loading, session } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Hasa signs people in with Google; email + password stays only for accounts made before that (and on previews, where Google is off)
  const [preview, setPreview] = useState(false);
  useEffect(() => setPreview(isUnlistedPreview()), []);

  useEffect(() => {
    if (!loading && session) router.replace(next);
  }, [loading, session, next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else router.replace(next);
  }

  return (
    <AuthShell>
    <div className="card auth-card">
      <h1>Welcome back</h1>
      <p className="muted">Sign in to see this week&apos;s lessons and quizzes.</p>
      <GoogleSignIn next={next} divider={false} />
      <details className="older-login" open={preview || undefined}>
        <summary>Sign in with email and password (older accounts)</summary>
        <p className="small muted" style={{ marginTop: ".4rem" }}>
          Made your Hasa account with a password before? It still works here. If it&apos;s a Gmail address, you can also tap
          Continue with Google: it opens the same account, with your courses and scores.
        </p>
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
        <button className="btn btn-accent btn-full" disabled={busy}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <div className="small mt">
        <Link href="/forgot">Forgot password?</Link>
      </div>
      </details>
      <p className="small mt muted">
        First time here?{" "}
        <Link href={`/signup${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`}>Create an account</Link>
      </p>
    </div>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="center-note">Loading…</div>}>
      <LoginForm />
    </Suspense>
  );
}
