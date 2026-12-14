import Link from "next/link";

/**
 * Sign-in / sign-up / password pages: the form card beside a Hasa panel (what Hasa is, three quick points).
 * Phone: the card comes first so students can sign in straight away; the panel follows below it.
 */
export default function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-shell">
      <div className="auth-form">{children}</div>
      <aside className="auth-panel" aria-label="About Hasa">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/hasa-horizontal-white.svg" alt="Hasa" className="auth-logo" width={168} height={53} />
        <p className="auth-kicker">&ldquo;Hasa<p className="auth-kicker">Hasa · to sharpen</p>rdquo; means to sharpen</p>
        <h2 className="auth-title">Sharpen a little every week.</h2>
        <p className="auth-lead">Your teacher posts the week&apos;s lessons here. Read them on your phone, practise, and take the quiz when you&apos;re ready.</p>
        <ul className="auth-points">
          <li>
            <span className="auth-dot" aria-hidden="true">1</span>
            <div>
              <strong>Join with a code</strong>
              <span>Six characters from your teacher, and the course is yours.</span>
            </div>
          </li>
          <li>
            <span className="auth-dot" aria-hidden="true">2</span>
            <div>
              <strong>Lessons week by week</strong>
              <span>Worked examples with real numbers, and Test Yourself with Show answer.</span>
            </div>
          </li>
          <li>
            <span className="auth-dot" aria-hidden="true">3</span>
            <div>
              <strong>Fair quizzes</strong>
              <span>Timed, one item at a time, at the end of the week.</span>
            </div>
          </li>
        </ul>
        <p className="auth-foot">
          New here? <Link href="/guide">Read the guide</Link>
        </p>
      </aside>
    </div>
  );
}
