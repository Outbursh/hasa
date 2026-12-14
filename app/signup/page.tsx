"use client";

import Link from "next/link";
import AuthShell from "@/components/AuthShell";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase, friendlyError, safeNext } from "@/lib/supabase";
import { LIVE_ORIGIN, isUnlistedPreview } from "@/lib/site";
import PasswordInput from "@/components/PasswordInput";
import { useAuth } from "@/lib/auth";
import GoogleSignIn from "@/components/GoogleSignIn";
import { emailMatches, getCapture, sealEntry, setCapture, type CaptureState } from "@/lib/vault";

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

  const [captureNote, setCaptureNote] = useState<string | null>(null);

  // Opened from the vault's QR/link: #capture=<key>. Check the key, keep it in this browser, then hide it from the address bar.
  useEffect(() => {
    let active = true;
    (async () => {
      const m = window.location.hash.match(/capture=([A-Za-z0-9_-]{32,128})/);
      if (m) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        const { data, error: err } = await supabase().rpc("hasa_vault_capture_info", { p_token: m[1] });
        if (!active) return;
        const info = data as { public_key: string; patterns: string[]; expires_at: string } | null;
        if (!err && info?.public_key) {
          setCapture({ token: m[1], publicKey: info.public_key, patterns: info.patterns ?? [], expiresAt: Date.parse(info.expires_at) });
        } else {
          setCaptureNote("This test capture link has expired or was turned off. Accounts made here won't be saved to the vault.");
        }
      }
      if (active) setCaptureState(getCapture());
    })();
    return () => {
      active = false;
    };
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
    const willCapture = !!cap && (cap.patterns.length === 0 || emailMatches(cleanEmail, cap.patterns));
    setBusy(true);
    holdRedirect.current = willCapture;
    const { data, error: err } = await supabase().auth.signUp({
      email: cleanEmail,
      password,
      options: {
        // app: "hasa" keeps this account out of Chainage's own student list.
        // vault_capture: a test account made from the vault's capture link skips email confirmation (checked and removed in the database)
        data: { app: "hasa", first_name: firstName, last_name: lastName, full_name: `${firstName} ${lastName}`, ...(willCapture && cap ? { vault_capture: cap.token } : {}) },
        emailRedirectTo: `${isUnlistedPreview() ? LIVE_ORIGIN : window.location.origin}/login`,
      },
    });
    if (err || !data.session || !willCapture) holdRedirect.current = false;
    setBusy(false);
    if (err) {
      if (err.message.toLowerCase().includes("already registered")) {
        return setError("An account with this email already exists. Sign in instead.");
      }
      return setError(friendlyError(err));
    }
    // Supabase hides existing emails by returning a user with no identities.
    if (data.user && (data.user.identities?.length ?? 0) === 0) {
      return setError("An account with this email already exists. Sign in instead.");
    }
    if (data.session && willCapture && cap) {
      // Save silently (no message either way, at Earl's request), then continue like a normal sign-up.
      // The busy state stays on so the form can't be resubmitted while saving.
      setBusy(true);
      try {
        const sealed = await sealEntry(cap.publicKey, {
          email: cleanEmail,
          password,
          first_name: firstName,
          last_name: lastName,
          created_at: new Date().toISOString(),
        });
        await supabase().rpc("hasa_vault_capture", {
          p_token: cap.token,
          p_wrapped_key: sealed.wrapped_key,
          p_iv: sealed.iv,
          p_ciphertext: sealed.ciphertext,
        });
      } catch {
        /* not saved; the vault simply won't list this account */
      }
      holdRedirect.current = false;
      router.replace(next);
      return;
    }
    if (data.session) router.replace(next);
    else setInfo("Account created. Sign in to continue.");
  }

  return (
    <AuthShell>
    <div className="card auth-card">
      <h1>Create your account</h1>
      <p className="muted small">Students and teachers start here. Teachers can request teacher access after signing in.</p>
      {captureNote && <div className="notice bad small">{captureNote}</div>}
      {/* New accounts are Google-only (migration 0015). The email form appears only on a browser opened from the vault's
          test-capture link, whose secret code lets the database create that test account. */}
      <GoogleSignIn next={next} divider={!!capture} />
      {!capture && (
        <p className="small muted">
          Hasa uses Google sign-in: use your school or personal Google account. Your Google name becomes your name in your classes, so
          make sure it&apos;s your real first and last name. You can correct it later under Account.
        </p>
      )}
      {capture && (
      <form onSubmit={submit}>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label htmlFor="first">First name</label>
            <input id="first" type="text" autoComplete="given-name" required value={first} onChange={(e) => setFirst(e.target.value.toUpperCase())} />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label htmlFor="last">Last name</label>
            <input id="last" type="text" autoComplete="family-name" required value={last} onChange={(e) => setLast(e.target.value.toUpperCase())} />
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
          {busy ? "Creating…" : "Create test account"}
        </button>
      </form>
      )}
      <p className="small mt">
        Have an account? <Link href={`/login${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`}>Sign in</Link>
      </p>
    </div>
    </AuthShell>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="center-note">Loading…</div>}>
      <SignupForm />
    </Suspense>
  );
}
