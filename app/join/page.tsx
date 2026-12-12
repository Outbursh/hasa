"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { RequireAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";

interface Preview {
  id: string;
  code: string;
  title: string;
  term: string | null;
  school: string | null;
  join_open: boolean;
  teacher: string | null;
  sections: { id: string; name: string }[];
}

function Join() {
  const params = useSearchParams();
  const router = useRouter();
  const code = (params.get("code") ?? "").trim().toUpperCase();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState("");
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!code) {
        setLoading(false);
        return;
      }
      const { data, error: err } = await supabase().rpc("hasa_preview_course", { p_code: code });
      if (!active) return;
      if (err) setError(friendlyError(err));
      setPreview((data as Preview | null) ?? null);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [code]);

  async function join() {
    if (busy || !preview) return;
    if (preview.sections.length && !section) return setError("Please choose your section.");
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase().rpc("hasa_join_course", { p_code: code, p_section: section || null });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    // If the teacher must accept students first, the request is pending and the course stays closed for now.
    const { data: reqs } = await supabase().rpc("hasa_my_join_requests");
    if (((reqs as { course_id: string; status: string }[] | null) ?? []).some((r) => r.course_id === data && r.status === "pending")) {
      setWaiting(true);
      return;
    }
    router.replace(`/c/${data}`);
  }

  if (loading) return <div className="center-note">Looking up the course…</div>;
  if (!code || !preview)
    return (
      <div className="narrow card">
        <h1>Course not found</h1>
        <p>{code ? `No open course uses the code ${code}.` : "No join code given."} Check the code with your teacher.</p>
        {error && <div className="notice bad">{error}</div>}
        <Link className="btn btn-ghost" href="/dashboard">
          Back to my courses
        </Link>
      </div>
    );

  if (waiting)
    return (
      <div className="narrow card">
        <span className="course-code">{preview.code}</span>
        <h1 style={{ marginTop: ".3rem" }}>Request sent</h1>
        <p>
          Your teacher needs to accept you before <strong>{preview.title}</strong> opens for you. You&apos;ll see it on your Courses page once you&apos;re accepted.
        </p>
        <Link className="btn btn-accent" href="/dashboard">
          Go to my courses
        </Link>
      </div>
    );

  return (
    <div className="narrow card">
      <span className="course-code">{preview.code}</span>
      <h1 style={{ marginTop: ".3rem" }}>{preview.title}</h1>
      <p className="muted">
        {[preview.teacher, preview.term, preview.school].filter(Boolean).join(" · ")}
      </p>
      {!preview.join_open ? (
        <div className="notice info">This course isn&apos;t accepting new students right now. Ask your teacher to open joining.</div>
      ) : (
        <>
          {preview.sections.length > 0 && (
            <div className="field">
              <label htmlFor="section">Your section</label>
              <select id="section" value={section} onChange={(e) => setSection(e.target.value)}>
                <option value="">Choose…</option>
                {preview.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {error && <div className="notice bad">{error}</div>}
          <button className="btn btn-accent btn-full" onClick={join} disabled={busy}>
            {busy ? "Joining…" : "Join course"}
          </button>
        </>
      )}
    </div>
  );
}

export default function JoinPage() {
  return (
    <Suspense fallback={<div className="center-note">Loading…</div>}>
      <RequireAuth>
        <Join />
      </RequireAuth>
    </Suspense>
  );
}
