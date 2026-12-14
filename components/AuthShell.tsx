import Link from "next/link";

/**
 * Sign-in / sign-up / password pages: one card, the form on the left and, on wider screens, a light panel on the right
 * that shows what a student gets (a week's lessons with ticks, a Test Yourself answer behind Show answer).
 * Phones get only the form, under a short tagline, so signing in is the first thing they see.
 */
export default function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-shell">
      <div className="auth-form">
        <Link href="/" className="auth-mark" aria-label="Hasa home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.svg" alt="" width={30} height={30} />
          <span>&ldquo;Hasa&rdquo; means to sharpen</span>
        </Link>
        {children}
        <p className="auth-help">
          New to Hasa? <Link href="/guide">See how it works</Link>
        </p>
      </div>
      <aside className="auth-panel" aria-hidden="true">
        <div className="ap-stack">
          <div className="ap-card ap-outline">
            <div className="ap-top">
              <span className="ap-code">ME 322L · Week 1</span>
              <span className="ap-pct">3 of 5</span>
            </div>
            <div className="ap-bar">
              <span />
            </div>
            <ul>
              <li className="done">Irregular areas: why we measure them</li>
              <li className="done">Method 1: the grid method</li>
              <li className="done now">Method 2: Simpson&apos;s rule</li>
              <li>Lab activity and Test Yourself</li>
              <li className="quiz">Week 1 quiz</li>
            </ul>
          </div>
          <div className="ap-card ap-answer">
            <div className="ap-q">
              <b>Test Yourself 1.</b> Six strips of 0.5 cm. Area by Simpson&apos;s rule?
            </div>
            <div className="ap-reveal">
              <span>▾ Show answer</span>
              <strong>A ≈ 6.83 cm²</strong>
            </div>
          </div>
        </div>
        <div className="ap-words">
          <h2>Sharpen a little every week.</h2>
          <p>Lessons from your teacher, week by week. Practise, check your answers, then take the quiz when you&apos;re ready.</p>
        </div>
      </aside>
    </div>
  );
}
