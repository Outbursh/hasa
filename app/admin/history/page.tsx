"use client";

import Link from "next/link";
import { RequireAuth } from "@/lib/auth";
import HistoryList from "@/components/HistoryList";

export default function Page() {
  return (
    <RequireAuth role="admin">
      <div>
        <p><Link href="/admin">← Admin</Link></p>
        <h1>Change log</h1>
        <p className="muted">Who changed what, across all of Hasa: roles, join decisions, grading, quizzes, make-ups, grades, answer keys and review notes.</p>
        <HistoryList showCourse />
      </div>
    </RequireAuth>
  );
}
