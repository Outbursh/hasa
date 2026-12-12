"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";

export default function Home() {
  const { loading, session } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && session) router.replace("/dashboard");
  }, [loading, session, router]);

  return (
    <div>
      <section className="hero">
        <p className="course-code">Hasa · to sharpen</p>
        <h1>Weekly lessons and honest quizzes, in one place.</h1>
        <p>
          Teachers build their course week by week. Students join with a code, read the lesson, and test themselves.
          Grew out of Chainage, the CE 212 surveying portal at TUP Visayas.
        </p>
        <div className="row mt">
          <Link className="btn btn-accent" href="/signup">
            Create an account
          </Link>
          <Link className="btn btn-ghost" href="/login">
            Sign in
          </Link>
        </div>
        <p className="small muted mt">
          Already have a Chainage account? Sign in with the same email and password. New here? <Link href="/guide">Read the guide</Link>.
        </p>
      </section>
      <section className="features">
        <div className="card">
          <h3>Join with a code</h3>
          <p className="muted">Your teacher gives you a six-character code. Enter it once and the course is yours.</p>
        </div>
        <div className="card">
          <h3>Lessons by week</h3>
          <p className="muted">Readable on a phone, with equations, diagrams and callouts that point out the traps.</p>
        </div>
        <div className="card">
          <h3>Built for teachers</h3>
          <p className="muted">Sections, rosters and a lesson editor. Quizzes that resist cheating are coming next.</p>
        </div>
      </section>
    </div>
  );
}
