"use client";

import { useEffect, useRef, useState } from "react";

// In-app replacement for window.confirm / window.prompt, which some browsers (including the
// Claude desktop app's built-in browser and some in-app/webview browsers) don't support.

interface DialogRequest {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string | null;
  danger?: boolean;
  input?: { placeholder?: string; defaultValue?: string; readOnly?: boolean };
  resolve: (value: string | boolean | null) => void;
}

let open: ((r: DialogRequest) => void) | null = null;

function request(r: Omit<DialogRequest, "resolve">): Promise<string | boolean | null> {
  return new Promise((resolve) => {
    if (!open) {
      // Host not mounted (shouldn't happen): fail safe, i.e. treat as "cancel".
      resolve(null);
      return;
    }
    open({ ...r, resolve });
  });
}

/** Resolves true when confirmed, false when cancelled. */
export async function confirmDialog(message: string, opts: { title?: string; confirmLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  return (await request({ message, ...opts })) === true;
}

/** Resolves the typed text, or null when cancelled. */
export async function promptDialog(message: string, opts: { title?: string; placeholder?: string; confirmLabel?: string; danger?: boolean } = {}): Promise<string | null> {
  const v = await request({ message, title: opts.title, confirmLabel: opts.confirmLabel, danger: opts.danger, input: { placeholder: opts.placeholder } });
  return typeof v === "string" ? v : null;
}

/** Shows text selected in a box so the person can copy it by hand (used when the clipboard API is blocked). */
export async function showCopyDialog(text: string): Promise<void> {
  await request({ title: "Copy this", message: "Your browser blocked automatic copying. Select the text below and copy it.", input: { defaultValue: text, readOnly: true }, confirmLabel: "Done", cancelLabel: null });
}

/** Copies to the clipboard, falling back to the copy dialog. Resolves true if copied automatically. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    await showCopyDialog(text);
    return false;
  }
}

export function DialogHost() {
  const [req, setReq] = useState<DialogRequest | null>(null);
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    open = (r) => {
      setValue(r.input?.defaultValue ?? "");
      setReq(r);
    };
    return () => {
      open = null;
    };
  }, []);

  useEffect(() => {
    if (!req) return;
    const t = setTimeout(() => {
      if (req.input) {
        inputRef.current?.focus();
        if (req.input.readOnly) inputRef.current?.select();
      } else okRef.current?.focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close(req.input ? null : false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req]);

  function close(v: string | boolean | null) {
    req?.resolve(v);
    setReq(null);
  }

  if (!req) return null;
  const ok = () => close(req.input && !req.input.readOnly ? value : true);
  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close(req.input ? null : false)}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-title">
        <h3 id="dlg-title">{req.title ?? (req.danger ? "Are you sure?" : "Please confirm")}</h3>
        <p style={{ whiteSpace: "pre-line" }}>{req.message}</p>
        {req.input && (
          <input
            ref={inputRef}
            type="text"
            value={value}
            readOnly={req.input.readOnly}
            placeholder={req.input.placeholder}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && ok()}
            onFocus={(e) => req.input?.readOnly && e.currentTarget.select()}
          />
        )}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: "1rem" }}>
          {req.cancelLabel !== null && (
            <button className="btn btn-ghost btn-small" onClick={() => close(req.input ? null : false)}>
              {req.cancelLabel ?? "Cancel"}
            </button>
          )}
          <button ref={okRef} className={`btn btn-small ${req.danger ? "btn-danger-solid" : "btn-accent"}`} onClick={ok}>
            {req.confirmLabel ?? "OK"}
          </button>
        </div>
      </div>
    </div>
  );
}
