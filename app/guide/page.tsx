"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/lib/auth";

type Role = "student" | "teacher" | "admin";

interface Step {
  title: string;
  body: string;
  link?: { href: string; label: string };
}

const GUIDES: Record<Role, { intro: string; steps: Step[]; tips: string[] }> = {
  student: {
    intro: "Hasa is where your teacher posts each week's lessons. Here's how to get going.",
    steps: [
      {
        title: "Create your account (or sign in)",
        body: "Tap Continue with Google and pick your school or personal Google account. Make sure your Google name is your real first and last name so your teacher can find you on the class list.",
        link: { href: "/signup", label: "Create account" },
      },
      {
        title: "Join your course",
        body: "Your teacher gives you a 6-character join code or a join link. On your Courses page, type the code and press Continue, then pick your section. Your teacher then accepts your request; until then it shows as \u201cWaiting for your teacher\u201d on your Courses page.",
        link: { href: "/dashboard", label: "Go to Courses" },
      },
      {
        title: "Open the current week",
        body: "Inside the course, lessons are grouped by week. Open the week your teacher is on and read the lessons in order. Use the arrows at the bottom of each lesson to move to the next one.",
      },
      {
        title: "Work through the examples",
        body: "Worked examples use real numbers. Redo them with your own calculator. That's the fastest way to find what you haven't understood yet.",
      },
      {
        title: "Finish with Test Yourself",
        body: "Each week ends with Test Yourself questions. Answer them on paper first, then tap Show answer under each one to check.",
      },
    ],
    tips: [
      "Don't see a lesson? Your teacher hasn't opened that week yet.",
      "Picked the wrong section? Ask your teacher; they can move you.",
      "Joined but can't see the course yet? Your teacher hasn't accepted your request.",
      "Made your account with a password before Hasa switched to Google? Open “Sign in with email and password” on the sign-in page (Forgot password? is there too), or tap Continue with Google if it's a Gmail address.",
      "Hasa works on phones. Add it to your home screen from your browser's menu for quick access.",
      "Are you a teacher? Press “Request teacher access” on your Courses page. Once an administrator approves it, the teacher guide appears here.",
    ],
  },
  teacher: {
    intro: "Set up a course, add your students, and publish a week at a time.",
    steps: [
      {
        title: "Get teacher access",
        body: "Create an account, then on your Courses page press “Request teacher access” and enter your school. An administrator approves it, and the teacher tools appear.",
        link: { href: "/dashboard", label: "Go to Courses" },
      },
      {
        title: "Create your course",
        body: "Press “+ New course” and enter the course code and title (for example ME 322L, Mechanical Engineering Laboratory 1). A join code is made for you right away.",
      },
      {
        title: "Add sections",
        body: "In the course, open “Sections & joining” and add your sections (for example BSME 3-A). When a course has sections, students must pick one when they join.",
      },
      {
        title: "Share the join code",
        body: "Copy the code or the join link from “Sections & joining” and post it to your class. Close joining once everyone is in, or make a new code if it leaks.",
      },
      {
        title: "Accept your students",
        body: "Students who use the code wait in the “Students” tab under “Waiting for approval” until you accept them (there's an Accept all button). A number on the tab and on your course card shows how many are waiting. You can turn this off in “Sections & joining” if you want open joining.",
      },
      {
        title: "Write your lessons",
        body: "In “Weeks & lessons”, add a week, then add lessons. The editor has headings, text with math, equations, images, callouts, hidden answers (students tap to see them) and dividers. It saves every 30 seconds and on Ctrl+S, with a live preview beside it.",
      },
      {
        title: "Publish when ready",
        body: "Students see a lesson only when the lesson is Published and its week is Shown. Use the “Student view” tab to check exactly what they'll see.",
      },
      {
        title: "Manage your roster",
        body: "“Students” lists everyone who joined, with search, a section filter, moving between sections, drop and restore, and a CSV download.",
      },
    ],
    tips: [
      "Keep a week hidden while you're still writing it. Hidden weeks are invisible to students.",
      "Archive the course at the end of the term instead of deleting it. Everything is kept and can be restored.",
      "Images up to 5 MB can be uploaded straight into a lesson.",
      "Quizzes pick questions from a lesson range you choose, one item at a time with a timer. Leaving the page and AI-assisted answers are flagged for you in the results.",
    ],
  },
  admin: {
    intro: "Administrators approve teachers and look after the platform.",
    steps: [
      {
        title: "Approve teacher requests",
        body: "Open Admin → Teacher requests. Approve or decline each one. Approved users get the teacher tools on their next visit.",
        link: { href: "/admin", label: "Open Admin" },
      },
      {
        title: "Manage roles",
        body: "Admin → Users lists everyone who has signed in to Hasa. You can switch a user between student and teacher there.",
      },
      {
        title: "Look across courses",
        body: "Admin → All courses lists every course on the platform, with owner and status. Admins can open and help with any course.",
      },
      {
        title: "Test accounts (Vault)",
        body: "The Vault saves logins of test accounts you make while testing on your devices. Turn on capture, scan the QR on each device, and sign up there; logins are saved encrypted.",
        link: { href: "/vault", label: "Open Vault" },
      },
    ],
    tips: [
      "Turn test capture off when you're done testing. It also switches off by itself after 2 hours.",
      "Never share your vault password; it can't be recovered.",
    ],
  },
};

function Guide() {
  const { profile } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const myRole = (profile?.platform_role as Role | undefined) ?? null;
  // Signed-in students only see the student guide; teachers see student + teacher; admins see all.
  // Signed-out visitors see student + teacher (prospective teachers read it before signing up).
  const tabs: Role[] =
    myRole === "admin" ? ["student", "teacher", "admin"] : myRole === "teacher" ? ["student", "teacher"] : myRole === "student" ? ["student"] : ["student", "teacher"];
  const asked = params.get("role") as Role | null;
  const pick = (): Role => (asked && tabs.includes(asked) ? asked : myRole && tabs.includes(myRole) ? myRole : "student");
  const [role, setRole] = useState<Role>(pick);

  useEffect(() => {
    setRole(pick());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, myRole]);

  const g = GUIDES[role];
  const label: Record<Role, string> = { student: "Students", teacher: "Teachers", admin: "Admins" };

  return (
    <div className="reading">
      <span className="course-code">Getting started</span>
      <h1 style={{ marginTop: ".3rem" }}>How to use Hasa</h1>
      {tabs.length > 1 && <div className="tabs" role="tablist">
        {tabs.map((r) => (
          <button
            key={r}
            role="tab"
            aria-selected={role === r}
            className={role === r ? "active" : ""}
            onClick={() => {
              setRole(r);
              router.replace(`/guide?role=${r}`, { scroll: false });
            }}
          >
            {label[r]}
          </button>
        ))}
      </div>}
      <p className="muted">{g.intro}</p>
      <ol className="guide-steps">
        {g.steps.map((s, i) => (
          <li key={s.title} className="card">
            <div className="guide-num">{i + 1}</div>
            <div>
              <h3 style={{ marginBottom: ".25rem" }}>{s.title}</h3>
              <p style={{ margin: 0 }}>{s.body}</p>
              {s.link && (
                <Link className="btn btn-ghost btn-small mt" href={s.link.href} style={{ marginTop: ".6rem" }}>
                  {s.link.label} →
                </Link>
              )}
            </div>
          </li>
        ))}
      </ol>
      <section className="callout tip mt-lg">
        <div className="callout-label">Good to know</div>
        <ul style={{ margin: 0, paddingLeft: "1.2rem" }}>
          {g.tips.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export default function GuidePage() {
  return (
    <Suspense fallback={<div className="center-note">Loading…</div>}>
      <Guide />
    </Suspense>
  );
}
