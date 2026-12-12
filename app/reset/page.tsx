"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase, friendlyError } from "@/lib/supabase";
import PasswordInput from "@/components/PasswordInput";
import { useAuth } from "@/lib/auth";

/** The reset email lands here; supabase-js reads the recovery token from the URL and signs the user in. */
export default function ResetPage() {
  const { loading, session } = useAuth();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    const { error: err } = await supabase().auth.updateUser({ password });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else {
      setDone(true);
      setTimeout(() => router.replace("/dashboard"), 1500);
    }
  }

  if (loading) return <div className="center-note">Checking your reset link…</div>;
  if (!session)
    return (
      <div className="narrow card">
        <h1>Link expired</h1>
        <p>This reset link is invalid or has expired. Request a new one.</p>
        <Link className="btn btn-accent" href="/forgot">
          Send a new link
        </Link>
      </div>
    );

  return (
    <div className="narrow card">
      <h1>Choose a new password</h1>
      {done ? (
        <div className="notice ok">Password updated. Taking you to your courses…</div>
      ) : (
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="pw">New password</label>
            <PasswordInput id="pw" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="pw2">Confirm new password</label>
            <PasswordInput id="pw2" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          {error && <div className="notice bad">{error}</div>}
          <button className="btn btn-accent btn-full" disabled={busy}>
            {busy ? "Saving…" : "Save password"}
          </button>
        </form>
      )}
    </div>
  );
}
