"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase, friendlyError, safeNext } from "@/lib/supabase";
import PasswordInput from "@/components/PasswordInput";
import { useAuth } from "@/lib/auth";
import { emailMatches, exampleFor, getCapture, sealEntry, type CaptureState } from "@/lib/vault";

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
  // Test capture: only on a browser where the admin switched it on in the vault (expires by itself).
  const [capture, setCaptureState] = useState<CaptureState | null>(null);
  const holdRedirect = useRef(false);

  useEffect(() => {
    setCaptureState(getCapture());
  }, []);

  useEffect(() => {
    if (!loading && session && !holdRedirect.current) router.replace(next);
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
    const cleanEmail = email.trim().toLowerCase();
    const cap = getCapture();
    const willCapture = !!cap && emailMatches(cleanEmail, cap.patterns);
    setBusy(true);
    holdRedirect.current = willCapture;
    const { data, error: err } = await supabase().auth.signUp({
      email: cleanEmail,
      password,
      options: {
        // app: "hasa" keeps this account out of Chainage's own student list.
        data: { app: "hasa", first_name: firstName, last_name: lastName, full_name: `${firstName} ${lastName}` },
        emailRedirectTo: `${window.location.origin}/login`,
      },
    });
    if (err || !data.session || !willCapture) holdRedirect.current = false;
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
    if (data.session && willCapture && cap) {
      setBusy(true);
      let saved = false;
      try {
        const sealed = await sealEntry(cap.publicKey, {
          email: cleanEmail,
          password,
          first_name: firstName,
          last_name: lastName,
          created_at: new Date().toISOString(),
        });
        const { data: ok, error: capErr } = await supabase().rpc("hasa_vault_capture", {
          p_wrapped_key: sealed.wrapped_key,
          p_iv: sealed.iv,
          p_ciphertext: sealed.ciphertext,
        });
        saved = !capErr && ok === true;
      } catch {
        saved = false;
      }
      setBusy(false);
      setInfo(saved ? "Test account created and saved to your vault." : "Test account created, but it couldn't be saved to the vault. Note the login yourself.");
      setTimeout(() => {
        holdRedirect.current = false;
        router.replace(next);
      }, saved ? 1200 : 4000);
      return;
    }
    if (data.session) router.replace(next);
    else setInfo("Account created. Check your email to confirm it, then sign in.");
  }

  return (
    <div className="narrow card">
      <h1>Create your account</h1>
      <p className="muted small">Students and teachers start here. Teachers can request teacher access after signing in.</p>
      {capture && (
        <div className="notice info small">
          <strong>Test capture is on in this browser</strong> until {new Date(capture.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Accounts
          with emails in your test formats (e.g. <code>{exampleFor(capture.patterns[0])}</code>) are saved to your vault. Other emails are not saved.
        </div>
      )}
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
