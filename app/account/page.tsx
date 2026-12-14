"use client";

import { useState } from "react";
import { RequireAuth, useAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";
import PasswordInput from "@/components/PasswordInput";

function Account() {
  const { profile, refreshProfile } = useAuth();
  const me = profile!;
  const [first, setFirst] = useState((me.first_name ?? "").toUpperCase());
  const [last, setLast] = useState((me.last_name ?? "").toUpperCase());
  const [school, setSchool] = useState(me.school ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const f = first.trim();
    const l = last.trim();
    if (!f || !l) return setMsg({ ok: false, text: "First and last name are required." });
    setBusy(true);
    const { error } = await supabase()
      .from("hasa_profiles")
      .update({ first_name: f, last_name: l, full_name: `${f} ${l}`, school: school.trim() || null })
      .eq("id", me.id);
    setBusy(false);
    if (error) return setMsg({ ok: false, text: friendlyError(error) });
    await refreshProfile();
    setMsg({ ok: true, text: "Saved." });
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (pw.length < 8) return setPwMsg({ ok: false, text: "Use at least 8 characters." });
    if (pw !== pw2) return setPwMsg({ ok: false, text: "The two passwords don't match." });
    setBusy(true);
    const { error } = await supabase().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return setPwMsg({ ok: false, text: friendlyError(error) });
    setPw("");
    setPw2("");
    setPwMsg({ ok: true, text: "Password changed." });
  }

  return (
    <div className="narrow">
      <h1>Account</h1>
      <form className="card" onSubmit={saveProfile}>
        <h3>Your details</h3>
        <p className="small muted">{me.email}</p>
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label>First name</label>
            <input type="text" value={first} onChange={(e) => setFirst(e.target.value.toUpperCase())} />
          </div>
          <div className="field" style={{ flex: 1, minWidth: 140 }}>
            <label>Last name</label>
            <input type="text" value={last} onChange={(e) => setLast(e.target.value.toUpperCase())} />
          </div>
        </div>
        <div className="field">
          <label>School</label>
          <input type="text" value={school} onChange={(e) => setSchool(e.target.value)} />
        </div>
        {msg && <div className={`notice ${msg.ok ? "ok" : "bad"}`}>{msg.text}</div>}
        <button className="btn" disabled={busy}>
          Save
        </button>
      </form>
      <form className="card mt" onSubmit={changePassword}>
        <h3>Change password</h3>
        <div className="field">
          <label>New password</label>
          <PasswordInput autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        </div>
        <div className="field">
          <label>Confirm new password</label>
          <PasswordInput autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </div>
        {pwMsg && <div className={`notice ${pwMsg.ok ? "ok" : "bad"}`}>{pwMsg.text}</div>}
        <button className="btn" disabled={busy}>
          Change password
        </button>
      </form>
    </div>
  );
}

export default function AccountPage() {
  return (
    <RequireAuth>
      <Account />
    </RequireAuth>
  );
}
