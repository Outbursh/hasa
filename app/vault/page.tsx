"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RequireAuth, useAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";
import PasswordInput from "@/components/PasswordInput";
import {
  CAPTURE_HOURS,
  clearCapture,
  createVaultKeys,
  getCapture,
  nextAlias,
  openEntry,
  setCapture,
  unlockVault,
  type CaptureState,
  type CapturedLogin,
  type VaultConfig,
} from "@/lib/vault";

const IDLE_LOCK_MS = 10 * 60_000;

interface EntryRow {
  id: string;
  user_id: string;
  email: string;
  label: string | null;
  wrapped_key: string;
  iv: string;
  ciphertext: string;
  created_at: string;
}
interface Opened extends EntryRow {
  login: CapturedLogin | null;
}

const deleteErrors: Record<string, string> = {
  has_chainage_profile: "This account also has a Chainage profile, so it isn't deleted from here.",
  owns_courses: "This account owns a Hasa course. Delete or hand over its courses first.",
  not_a_test_account: "This doesn't look like a test account, so it wasn't deleted.",
  not_in_vault: "This account isn't in the vault.",
};

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-ghost btn-small"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        } catch {
          window.prompt("Copy this:", text);
        }
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

function Vault() {
  const { profile } = useAuth();
  const me = profile!;
  const [cfg, setCfg] = useState<VaultConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const keyRef = useRef<CryptoKey | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [entries, setEntries] = useState<Opened[]>([]);
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [capture, setCaptureUi] = useState<CaptureState | null>(null);

  // setup / unlock forms
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [base, setBase] = useState(me.email ?? "");

  const lock = useCallback(() => {
    keyRef.current = null;
    setUnlocked(false);
    setEntries([]);
    setShown({});
    setPw("");
  }, []);

  const loadConfig = useCallback(async () => {
    const { data, error: err } = await supabase().from("hasa_vault_config").select("*").maybeSingle();
    if (err) setError(friendlyError(err));
    setCfg((data as VaultConfig | null) ?? null);
    if (data?.capture_base_email) setBase(data.capture_base_email);
    setLoading(false);
  }, []);

  const loadEntries = useCallback(async () => {
    const priv = keyRef.current;
    if (!priv) return;
    const { data, error: err } = await supabase().from("hasa_vault_entries").select("*").order("created_at", { ascending: false });
    if (err) return setError(friendlyError(err));
    const rows = (data ?? []) as EntryRow[];
    const opened = await Promise.all(
      rows.map(async (r) => {
        try {
          return { ...r, login: await openEntry(priv, r) };
        } catch {
          return { ...r, login: null };
        }
      }),
    );
    setEntries(opened);
  }, []);

  useEffect(() => {
    loadConfig();
    setCaptureUi(getCapture());
  }, [loadConfig]);

  // Lock after 10 minutes without activity, and whenever the page is left.
  useEffect(() => {
    if (!unlocked) return;
    let last = Date.now();
    const bump = () => (last = Date.now());
    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => {
      if (Date.now() - last > IDLE_LOCK_MS) lock();
      setCaptureUi(getCapture());
    }, 15_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(t);
    };
  }, [unlocked, lock]);
  useEffect(() => () => lock(), [lock]);

  async function setup(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (pw.length < 10) return setError("Use at least 10 characters for the vault password.");
    if (pw !== pw2) return setError("The two vault passwords don't match.");
    if (!/^[^@+\s]+@[^@\s]+\.[^@\s]+$/.test(base.trim())) return setError("Enter your base email without a +tag, e.g. sotoearl@gmail.com.");
    if (pw === base.trim()) return setError("Choose a vault password different from your email.");
    setBusy(true);
    try {
      const keys = await createVaultKeys(pw);
      const { error: err } = await supabase()
        .from("hasa_vault_config")
        .insert({ owner_id: me.id, ...keys, capture_base_email: base.trim().toLowerCase() });
      if (err) throw err;
      await loadConfig();
      setPw2("");
      setMsg("Vault created. Unlock it with your vault password.");
    } catch (err) {
      setError(friendlyError(err));
    }
    setBusy(false);
  }

  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    if (busy || !cfg) return;
    setBusy(true);
    setError(null);
    try {
      keyRef.current = await unlockVault(cfg, pw);
      setPw("");
      setUnlocked(true);
      await loadEntries();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't unlock the vault.");
    }
    setBusy(false);
  }

  async function saveBase(e: React.FormEvent) {
    e.preventDefault();
    const b = base.trim().toLowerCase();
    if (!/^[^@+\s]+@[^@\s]+\.[^@\s]+$/.test(b)) return setError("Enter your base email without a +tag, e.g. sotoearl@gmail.com.");
    setBusy(true);
    const { error: err } = await supabase().from("hasa_vault_config").update({ capture_base_email: b }).eq("id", 1);
    setBusy(false);
    if (err) return setError(friendlyError(err));
    await loadConfig();
    if (getCapture() && cfg) setCaptureUi(setCapture(cfg.public_key, b));
    setMsg("Base email saved.");
  }

  function captureOn() {
    if (!cfg?.capture_base_email) return setError("Save a base email first.");
    const s = setCapture(cfg.public_key, cfg.capture_base_email);
    if (!s) return setError("This browser blocks local storage, so capture can't be switched on here.");
    setCaptureUi(s);
    setMsg(`Test capture is on in this browser for ${CAPTURE_HOURS} hours.`);
  }
  function captureOff() {
    clearCapture();
    setCaptureUi(null);
    setMsg("Test capture is off.");
  }

  async function saveLabel(row: Opened, label: string) {
    if ((row.label ?? "") === label) return;
    const { error: err } = await supabase().from("hasa_vault_entries").update({ label: label.trim() || null }).eq("id", row.id);
    if (err) return setError(friendlyError(err));
    setEntries((es) => es.map((x) => (x.id === row.id ? { ...x, label: label.trim() || null } : x)));
  }

  async function deleteAccount(row: Opened) {
    if (!window.confirm(`Delete the test account ${row.email}? Its Hasa enrollments and data are removed too. This can't be undone.`)) return;
    setBusy(true);
    const { error: err } = await supabase().rpc("hasa_vault_delete_account", { p_user: row.user_id });
    setBusy(false);
    if (err) {
      const code = Object.keys(deleteErrors).find((k) => err.message.includes(k));
      return setError(code ? deleteErrors[code] : friendlyError(err));
    }
    setMsg(`Deleted ${row.email}.`);
    await loadEntries();
  }

  async function removeEntry(row: Opened) {
    if (!window.confirm(`Remove ${row.email} from the vault? The account itself stays; only the saved login is forgotten.`)) return;
    const { error: err } = await supabase().from("hasa_vault_entries").delete().eq("id", row.id);
    if (err) return setError(friendlyError(err));
    await loadEntries();
  }

  async function resetVault() {
    const typed = window.prompt(
      "Reset the vault?\nEvery saved test login is deleted and can't be recovered. The test accounts themselves stay.\nUse this if you forgot the vault password.\n\nType RESET to confirm:",
    );
    if (typed !== "RESET") return;
    setBusy(true);
    const sb = supabase();
    const del = await sb.from("hasa_vault_entries").delete().not("id", "is", null);
    const cfgDel = del.error ? del : await sb.from("hasa_vault_config").delete().eq("id", 1);
    setBusy(false);
    if (del.error || cfgDel.error) return setError(friendlyError(del.error || cfgDel.error));
    clearCapture();
    setCaptureUi(null);
    lock();
    setCfg(null);
    setMsg("Vault reset. Create a new one below.");
  }

  if (loading) return <div className="center-note">Loading vault…</div>;

  const used = entries.map((e) => e.email);
  const suggestion = cfg?.capture_base_email ? nextAlias(cfg.capture_base_email, used) : null;

  return (
    <div className="reading">
      <h1>Test-account vault</h1>
      <p className="muted small">
        Only you can open this page. Logins are encrypted in your browser with your vault password, so the database never holds them
        in readable form. Only accounts made with your <code>+test</code> emails are saved; real students&apos; passwords never are.
      </p>
      {error && <div className="notice bad">{error}</div>}
      {msg && <div className="notice ok">{msg}</div>}

      {!cfg ? (
        <form className="card" onSubmit={setup}>
          <h2>Create your vault</h2>
          <div className="field">
            <label>Base email</label>
            <input type="email" value={base} onChange={(e) => setBase(e.target.value)} />
            <div className="hint">
              Test accounts use this email with a tag, e.g. <code>{(base || "you@gmail.com").replace("@", "+test1@")}</code>. Gmail delivers these to your inbox.
            </div>
          </div>
          <div className="field">
            <label>Vault password</label>
            <PasswordInput autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            <div className="hint">At least 10 characters, different from your sign-in password.</div>
          </div>
          <div className="field">
            <label>Confirm vault password</label>
            <PasswordInput autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
          </div>
          <div className="notice info small">If you forget the vault password, the saved logins can&apos;t be recovered. You can reset the vault and start over.</div>
          <button className="btn btn-accent" disabled={busy}>
            {busy ? "Creating…" : "Create vault"}
          </button>
        </form>
      ) : !unlocked ? (
        <form className="card" onSubmit={unlock}>
          <h2>Unlock</h2>
          <div className="field">
            <label>Vault password</label>
            <PasswordInput autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
          </div>
          <div className="row">
            <button className="btn btn-accent" disabled={busy || !pw}>
              {busy ? "Unlocking…" : "Unlock"}
            </button>
            <button type="button" className="btn btn-danger btn-small" onClick={resetVault} disabled={busy}>
              Forgot it? Reset vault…
            </button>
          </div>
          <p className="hint mt">Test capture on this browser: {capture ? `on until ${new Date(capture.expiresAt).toLocaleTimeString()}` : "off"}.</p>
        </form>
      ) : (
        <>
          <section className="card">
            <div className="spread">
              <h2 style={{ margin: 0 }}>Test capture</h2>
              <span className={`pill ${capture ? "on" : ""}`}>{capture ? `On until ${new Date(capture.expiresAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : "Off"}</span>
            </div>
            <p className="small muted mt">
              While it&apos;s on, accounts created on the normal sign-up page <strong>in this browser</strong> with a <code>+tag</code> email are saved here
              automatically. It turns itself off after {CAPTURE_HOURS} hours.
            </p>
            <div className="row">
              {capture ? (
                <button className="btn btn-ghost btn-small" onClick={captureOff}>
                  Turn off
                </button>
              ) : (
                <button className="btn btn-accent btn-small" onClick={captureOn}>
                  Turn on for {CAPTURE_HOURS} hours
                </button>
              )}
              <button className="btn btn-ghost btn-small" onClick={lock}>
                Lock vault
              </button>
            </div>
            {suggestion && (
              <div className="notice info small mt">
                Next free test email: <code>{suggestion}</code> <CopyButton text={suggestion} />
                <div className="mt" style={{ marginTop: ".4rem" }}>
                  To make one: sign out, open <strong>Create account</strong>, use that email, then sign back in as yourself.
                </div>
              </div>
            )}
            <form className="row mt" onSubmit={saveBase}>
              <input type="email" value={base} onChange={(e) => setBase(e.target.value)} style={{ flex: "1 1 220px" }} aria-label="Base email" />
              <button className="btn btn-ghost btn-small" disabled={busy || base.trim().toLowerCase() === cfg.capture_base_email}>
                Change base email
              </button>
            </form>
          </section>

          <section className="mt-lg">
            <div className="spread">
              <h2 style={{ margin: 0 }}>Saved test logins ({entries.length})</h2>
              <button className="btn btn-ghost btn-small" onClick={loadEntries}>
                Refresh
              </button>
            </div>
            {!entries.length && <p className="muted">Nothing saved yet. Turn on test capture, then create an account with a +test email.</p>}
            {entries.map((r) => (
              <div key={r.id} className="card" style={{ marginTop: ".8rem" }}>
                <div className="spread">
                  <div>
                    <strong>{r.login ? `${r.login.first_name} ${r.login.last_name}` : "Unreadable entry"}</strong>
                    <div className="small muted">Created {new Date(r.created_at).toLocaleString()}</div>
                  </div>
                  <input
                    type="text"
                    defaultValue={r.label ?? ""}
                    placeholder="Note, e.g. student in 2-D"
                    onBlur={(e) => saveLabel(r, e.target.value)}
                    style={{ flex: "0 1 240px" }}
                    aria-label="Note"
                  />
                </div>
                <div className="row mt" style={{ marginTop: ".6rem" }}>
                  <code style={{ flex: "1 1 220px" }}>{r.email}</code>
                  <CopyButton text={r.email} label="Copy email" />
                </div>
                {r.login && (
                  <div className="row" style={{ marginTop: ".4rem" }}>
                    <code style={{ flex: "1 1 220px" }}>{shown[r.id] ? r.login.password : "••••••••••"}</code>
                    <button type="button" className="btn btn-ghost btn-small" onClick={() => setShown((s) => ({ ...s, [r.id]: !s[r.id] }))}>
                      {shown[r.id] ? "Hide" : "Show"}
                    </button>
                    <CopyButton text={r.login.password} label="Copy password" />
                  </div>
                )}
                <div className="row" style={{ marginTop: ".6rem" }}>
                  <button className="btn btn-danger btn-small" disabled={busy} onClick={() => deleteAccount(r)}>
                    Delete test account
                  </button>
                  <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => removeEntry(r)}>
                    Remove from vault only
                  </button>
                </div>
              </div>
            ))}
          </section>

          <section className="card mt-lg">
            <h3>Reset vault</h3>
            <p className="small muted">Deletes every saved login and the vault itself. The test accounts stay. Use this if you forget the vault password.</p>
            <button className="btn btn-danger btn-small" onClick={resetVault} disabled={busy}>
              Reset vault…
            </button>
          </section>
        </>
      )}
    </div>
  );
}

export default function VaultPage() {
  return (
    <RequireAuth role="admin">
      <Vault />
    </RequireAuth>
  );
}
