"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { Profile } from "@/lib/types";

interface Item {
  key: string;
  label: string;
  hint: string;
  href?: string;
  done: boolean;
  manual?: boolean;
}

const store = {
  get(k: string): string | null {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  },
};

/** Marks that this user has opened a lesson (used by the student checklist). */
export function markLessonSeen(userId: string) {
  store.set(`hasa.seenLesson.${userId}`, "1");
}

/** First-visit checklist on the Courses page, per role. Ticks itself where Hasa can tell; the rest are ticked by hand. */
export default function WelcomeChecklist({ me, teachingCount, enrolledCount }: { me: Profile; teachingCount: number; enrolledCount: number }) {
  const role = me.platform_role;
  const dismissKey = `hasa.welcome.dismissed.${role}.${me.id}`;
  const manualKey = `hasa.welcome.manual.${me.id}`;
  const [hidden, setHidden] = useState(true);
  const [manual, setManual] = useState<Record<string, boolean>>({});
  const [counts, setCounts] = useState({ sections: 0, lessons: 0, published: 0, pending: 0, vault: false });

  useEffect(() => {
    setHidden(store.get(dismissKey) === "1");
    try {
      setManual(JSON.parse(store.get(manualKey) ?? "{}"));
    } catch {
      setManual({});
    }
  }, [dismissKey, manualKey]);

  useEffect(() => {
    if (role === "student" || hidden) return;
    let active = true;
    (async () => {
      const sb = supabase();
      const owned = await sb.from("hasa_courses").select("id").eq("owner_id", me.id);
      const ids = (owned.data ?? []).map((c: { id: string }) => c.id);
      const [s, l, p, r, v] = await Promise.all([
        ids.length ? sb.from("hasa_sections").select("id", { count: "exact", head: true }).in("course_id", ids) : Promise.resolve({ count: 0 }),
        ids.length ? sb.from("hasa_lessons").select("id", { count: "exact", head: true }).in("course_id", ids) : Promise.resolve({ count: 0 }),
        ids.length ? sb.from("hasa_lessons").select("id", { count: "exact", head: true }).in("course_id", ids).eq("published", true) : Promise.resolve({ count: 0 }),
        role === "admin" ? sb.from("hasa_teacher_requests").select("user_id", { count: "exact", head: true }).eq("status", "pending") : Promise.resolve({ count: 0 }),
        role === "admin" ? sb.from("hasa_vault_config").select("id", { count: "exact", head: true }) : Promise.resolve({ count: 0 }),
      ]);
      if (!active) return;
      setCounts({
        sections: s.count ?? 0,
        lessons: l.count ?? 0,
        published: p.count ?? 0,
        pending: r.count ?? 0,
        vault: (v.count ?? 0) > 0,
      });
    })();
    return () => {
      active = false;
    };
  }, [role, me.id, hidden, teachingCount]);

  if (hidden) return null;

  const named = !!(me.first_name?.trim() && me.last_name?.trim());
  let items: Item[];
  if (role === "student") {
    items = [
      { key: "name", label: "Check your name", hint: "Your teacher sees this on the class list.", href: "/account", done: named },
      { key: "join", label: "Join your course", hint: "Enter the join code from your teacher below.", done: enrolledCount > 0 },
      { key: "read", label: "Read your first lesson", hint: "Open the course, then the current week.", done: store.get(`hasa.seenLesson.${me.id}`) === "1" },
      { key: "test", label: "Try the Test Yourself questions", hint: "They're at the end of each week.", done: !!manual.test, manual: true },
    ];
  } else {
    items = [
      { key: "course", label: "Create your course", hint: "Press “+ New course” below.", done: teachingCount > 0 },
      { key: "sections", label: "Add your sections", hint: "In the course: Sections & joining.", done: counts.sections > 0 },
      { key: "lesson", label: "Add a week and write a lesson", hint: "In the course: Weeks & lessons.", done: counts.lessons > 0 },
      { key: "publish", label: "Publish a lesson and show its week", hint: "Check it in the Student view tab.", done: counts.published > 0 },
      { key: "share", label: "Share the join code with your class", hint: "Copy it from Sections & joining.", done: !!manual.share, manual: true },
    ];
    if (role === "admin") {
      items.push(
        { key: "requests", label: "Review teacher requests", hint: counts.pending ? `${counts.pending} waiting.` : "None waiting right now.", href: "/admin", done: counts.pending === 0 },
        { key: "vault", label: "Set up the test-account vault", hint: "Only needed if you test with extra accounts.", href: "/vault", done: counts.vault },
      );
    }
  }
  const doneCount = items.filter((i) => i.done).length;

  function tick(key: string) {
    const next = { ...manual, [key]: !manual[key] };
    setManual(next);
    store.set(manualKey, JSON.stringify(next));
  }

  return (
    <section className="card welcome mt">
      <div className="spread">
        <div>
          <h2 style={{ marginBottom: ".15rem" }}>Getting started</h2>
          <p className="small muted" style={{ margin: 0 }}>
            {doneCount} of {items.length} done ·{" "}
            <Link href={`/guide?role=${role}`}>Read the full guide</Link>
          </p>
        </div>
        <button
          className="btn btn-ghost btn-small"
          onClick={() => {
            store.set(dismissKey, "1");
            setHidden(true);
          }}
        >
          {doneCount === items.length ? "Done, hide this" : "Hide"}
        </button>
      </div>
      <div className="progress mt" aria-hidden="true">
        <div style={{ width: `${(doneCount / items.length) * 100}%` }} />
      </div>
      <ul className="checklist">
        {items.map((i) => (
          <li key={i.key} className={i.done ? "done" : ""}>
            {i.manual ? (
              <button className="check" aria-pressed={i.done} aria-label={`Mark “${i.label}” as done`} onClick={() => tick(i.key)}>
                {i.done ? "✓" : ""}
              </button>
            ) : (
              <span className="check" aria-hidden="true">
                {i.done ? "✓" : ""}
              </span>
            )}
            <div>
              <div className="check-label">{i.href && !i.done ? <Link href={i.href}>{i.label}</Link> : i.label}</div>
              <div className="small muted">{i.hint}</div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
