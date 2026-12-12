"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase, friendlyError, safeNext } from "@/lib/supabase";
import PasswordInput from "@/components/PasswordInput";
import { useAuth } from "@/lib/auth";

function SignupForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const { loading, session } = useAuth();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && session) router.replace(next);
  }, [loading, session, next, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setInfo(null);
    if (password.length < 8) return setError("Use at least 8 characters for your password.");
    if (password !== confirm) return setError("The two passwords don't match.");
    const firstName = first.trim();
    const lastName = last.trim();
    if (!firstName || !lastName) return setError("Please enter your first and last name.");
    setBusy(true);
    const { data, error: err } = await supabase().auth.signUp({
      email: email.trim().toLowerCase(),
      password,
      options: {
        // app: "hasa" keeps this account out of Chainage's own student list.
        data: { app: "hasa", first_name: firstName, last_name: lastName, full_name: `${firstName} ${lastName}` },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
    setBusy(false);
    if (err) {
      if (err.message.toLowerCase().includes("already registered")) {
        return setError("An account with this email already exists. Sign in instead (Chainage accounts work too).");
      }
      return setError(friendlyError(err));
    }
    // Supabase hides existing emails by returning a user with no identities.
    if (data.user && (data.user.identities?.length ?? 0) === 0) {
      return setError("An account with this email already exists. Sign in instead (Chainage accounts work too).");
    }
    if (data.session) router.replace(next);
    else setInfo("Account created. Check your email to confirm it, then sign in.");
  }

  return (
    <div className="narrow card">
      <h1>Create your account</h1>
      <p className="muted small">Students and teachers start here. Teachers can request teacher access after signing in.</p>
      <form onSubmit={submit}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label htmlFor="first">First name</label>
            <input id="first" type="text" autoComplete="given-name" required value={first} onChange={(e) => setFirst(e.target.value)} />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label htmlFor="last">Last name</label>
            <input id="last" type="text" autoComplete="family-name" required value={last} onChange={(e) => setLast(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <PasswordInput id="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="hint">At least 8 characters.</div>
        </div>
        <div className="field">
          <label htmlFor="confirm">Confirm password</label>
          <PasswordInput id="confirm" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </div>
        {error && <div className="notice bad">{error}</div>}
        {info && <div className="notice ok">{info}</div>}
        <button className="btn btn-accent btn-full" disabled={busy}>
          {busy ? "Creating…" : "Create account"}
        </button>
      </form>
      <p className="small mt">
        Have an account? <Link href={`/login${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`}>Sign in</Link>
      </p>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="center-note">Loading…</div>}>
      <SignupForm />
    </Suspense>
  );
}
