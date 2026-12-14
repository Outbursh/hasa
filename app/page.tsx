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
        <div className="hero-text">
          <p className="course-code">&ldquo;Hasa&rdquo; means to sharpen</p>
          <h1>Weekly lessons and honest quizzes, in one place.</h1>
          <p>Teachers build their course week by week. Students join with a code, read the lesson, check themselves, and take the quiz.</p>
          <div className="row mt">
            <Link className="btn btn-accent" href="/signup">
              Create an account
            </Link>
            <Link className="btn btn-ghost" href="/login">
              Sign in
            </Link>
          </div>
          <p className="small muted mt">
            New here? <Link href="/guide">Read the guide</Link>.
          </p>
        </div>
        {/* A small, static picture of a course week (not live data) */}
        <div className="hero-preview" aria-hidden="true">
          <div className="hp-card">
            <div className="hp-week">Week 1</div>
            <div className="hp-title">Measurement of Irregular Plane Areas</div>
            <ol className="hp-list">
              <li>Irregular areas: why we measure them</li>
              <li>Method 1: the grid method</li>
              <li>Method 2: Simpson&apos;s rule</li>
              <li>Lab activity and Test Yourself</li>
              <li className="hp-quiz">
                <span className="pill quiz">Quiz</span> Week 1 quiz <span className="pill on">Open</span>
              </li>
            </ol>
          </div>
          <div className="hp-card hp-answer">
            <div className="hp-q">
              <b>1.</b> 6 strips of 0.5 cm, ordinates 0, 2.4, 3.1, 3.3, 2.8, 1.6, 0. Area by Simpson&apos;s rule?
            </div>
            <div className="hp-reveal">▸ Show answer to 1</div>
          </div>
        </div>
      </section>
      <section className="features">
        <div className="card">
          <h3>Join with a code</h3>
          <p className="muted">Sign in with Google, enter your teacher&apos;s six-character code, and the course is yours.</p>
        </div>
        <div className="card">
          <h3>Lessons by week</h3>
          <p className="muted">Readable on a phone, with worked examples, equations, and Test Yourself answers behind Show answer.</p>
        </div>
        <div className="card">
          <h3>Quizzes that stay fair</h3>
          <p className="muted">Timed, one item at a time, with leave tracking and AI-trap items. Each sits right in its week.</p>
        </div>
      </section>
    </div>
  );
}
