import Link from "next/link";

export const metadata = { title: "Privacy · Hasa" };

// Plain-language privacy notice (Data Privacy Act of 2012, RA 10173). Linked from Google's sign-in screen.
// Keep it true to what the app actually stores; update the date when it changes.
export default function PrivacyPage() {
  return (
    <div className="narrow card">
      <h1>Privacy notice</h1>
      <p className="muted small">Last updated 13 December 2026</p>

      <h2>Who runs Hasa</h2>
      <p>
        Hasa is a learning platform built and run by Earl Gerard D. Soto. Questions or requests about your data:
        <a href="mailto:sotoearl@gmail.com"> sotoearl@gmail.com</a>.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>Your name and email address, and your school if you enter it.</li>
        <li>If you sign in with Google: your name, email address and profile picture from Google. Hasa never sees your Google password.</li>
        <li>The courses you join, the lessons you open, and your quiz answers, scores, timing and attempts.</li>
        <li>Quiz activity such as leaving the quiz page or going offline, which your teacher uses to keep quizzes fair.</li>
      </ul>

      <h2>Why we use it</h2>
      <p>
        Only to run your classes: to sign you in, show you your courses and lessons, run and grade quizzes, and let your
        teachers see your progress. We don&apos;t sell your data or use it for ads.
      </p>

      <h2>Who can see it</h2>
      <p>
        You, the teachers of the courses you join, and Hasa&apos;s administrator. Your data is stored with Supabase
        (database and sign-in) and the site is hosted on Vercel.
      </p>

      <h2>How long we keep it</h2>
      <p>
        For as long as your account is active and your courses need it. You can ask for a copy of your data, or for your
        account and data to be corrected or deleted, by emailing the address above.
      </p>

      <h2>Your rights</h2>
      <p>
        Under the Data Privacy Act of 2012 you can be informed, access, correct, object, ask for deletion, and file a
        complaint with the National Privacy Commission (privacy.gov.ph).
      </p>

      <p className="mt small">
        <Link href="/">Back to Hasa</Link>
      </p>
    </div>
  );
}
