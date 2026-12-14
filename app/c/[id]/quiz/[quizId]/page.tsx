"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { RequireAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";
import { Markdown } from "@/components/LessonBlocks";
import { quizStatus, type QuizListItem } from "@/components/course/StudentQuizzes";

interface Current {
  done: boolean;
  index: number;
  count: number;
  kind: "mc" | "numeric" | "written";
  prompt: string;
  choices: string[];
  unit: string | null;
  points: number;
  item_seconds_left: number;
  total_seconds_left: number | null;
  leaves: number;
  max_leaves: number;
  trap: string | null;
  title: string;
}
interface Result {
  done: boolean;
  score: number;
  total: number;
  finalized_by: string;
  leaves: number;
  /** written answers still waiting for the overnight check and the teacher (migration 0017) */
  written_pending?: number;
  review:
    | {
        i: number;
        kind: string;
        prompt: string;
        choices: string[];
        answer: string | null;
        correct: boolean;
        points: number;
        key: number | { value?: number; unit?: string; tol?: number; tol_type?: string; model?: string };
        explanation: string | null;
        late: boolean;
        /** written items */
        status?: "waiting" | "suggested" | "confirmed";
        awarded?: number | null;
        note?: string | null;
        suggested_reason?: string | null;
      }[]
    | null;
}

const ended: Record<string, string> = {
  completed: "You finished the quiz.",
  time: "Time ran out, so the quiz was submitted with your answers so far.",
  leave_limit: "The quiz ended because you left it more times than allowed.",
  teacher: "Your teacher ended this attempt.",
};

function clock(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

/** The runner: one item at a time, server-kept timers, leave/offline/reopen reporting. */
function Runner({ sessionId, onDone }: { sessionId: string; onDone: () => void }) {
  const [cur, setCur] = useState<Current | null>(null);
  const [answer, setAnswer] = useState("");
  const [left, setLeft] = useState(0);
  const [totalLeft, setTotalLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [leaves, setLeaves] = useState(0);
  const [warn, setWarn] = useState<string | null>(null);
  const curRef = useRef<Current | null>(null);
  // what's typed so far: a written answer is sent as it stands when its time runs out
  const answerRef = useRef("");
  const busyRef = useRef(false);
  const queue = useRef<{ type: string; ms?: number }[]>([]);
  const awaySince = useRef<number | null>(null);
  const offlineSince = useRef<number | null>(null);
  // keep the parent's callback in a ref so re-renders up there never re-run the "open" report below
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const opened = useRef(false);
  const lastLeaves = useRef(0);

  const show = useCallback(
    (c: Current | { done: true }) => {
      if (c.done) return doneRef.current();
      const cc = c as Current;
      curRef.current = cc;
      setCur(cc);
      setAnswer("");
      answerRef.current = "";
      setLeft(cc.item_seconds_left);
      setTotalLeft(cc.total_seconds_left);
      setLeaves(cc.leaves);
      lastLeaves.current = Math.max(lastLeaves.current, cc.leaves);
    },
    [],
  );

  const flush = useCallback(async () => {
    if (!queue.current.length || !navigator.onLine) return;
    const events = queue.current.splice(0, queue.current.length);
    const { data, error: err } = await supabase().rpc("hasa_quiz_report", { p_session: sessionId, p_events: events });
    if (err) {
      queue.current.unshift(...events);
      return;
    }
    if (data?.done) return doneRef.current();
    if (typeof data?.leaves === "number") {
      setLeaves(data.leaves);
      if (data.leaves > lastLeaves.current)
        setWarn(`That counted as leaving the quiz (${data.leaves} of ${data.max_leaves} allowed). Going over the limit ends your attempt.`);
      lastLeaves.current = data.leaves;
    }
  }, [sessionId]);

  // first load: report the open (a reopen after the first counts as a leave), then fetch the item
  useEffect(() => {
    let active = true;
    (async () => {
      if (!opened.current) {
        queue.current.push({ type: "open" });
        await flush();
        opened.current = true;
      }
      const { data, error: err } = await supabase().rpc("hasa_quiz_current", { p_session: sessionId });
      if (!active) return;
      if (err) setError(friendlyError(err));
      else show(data);
    })();
    return () => {
      active = false;
    };
  }, [sessionId, flush, show]);

  // leave tracking
  useEffect(() => {
    const away = () => {
      if (awaySince.current == null) awaySince.current = Date.now();
    };
    const back = () => {
      if (awaySince.current == null) return;
      const ms = Date.now() - awaySince.current;
      awaySince.current = null;
      if (ms < 800) return; // ignore flickers (e.g. a permission prompt)
      queue.current.push({ type: "leave", ms });
      flush();
    };
    const vis = () => (document.visibilityState === "hidden" ? away() : back());
    const goOffline = () => {
      setOnline(false);
      if (offlineSince.current == null) offlineSince.current = Date.now();
    };
    const goOnline = () => {
      setOnline(true);
      if (offlineSince.current != null) {
        queue.current.push({ type: "offline", ms: Date.now() - offlineSince.current });
        offlineSince.current = null;
      }
      flush();
    };
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("blur", away);
    window.addEventListener("focus", back);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    if (!navigator.onLine) goOffline();
    return () => {
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("blur", away);
      window.removeEventListener("focus", back);
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, [flush]);

  const submit = useCallback(
    async (value: string | null) => {
      const c = curRef.current;
      if (!c || busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setError(null);
      const { data, error: err } = await supabase().rpc("hasa_quiz_answer", { p_session: sessionId, p_index: c.index, p_answer: value });
      busyRef.current = false;
      setBusy(false);
      if (err) return setError(`${friendlyError(err)} Your answer wasn't sent; try again.`);
      show(data);
    },
    [sessionId, show],
  );

  // timers (the server is the judge; this only shows the countdown and moves on at zero)
  useEffect(() => {
    if (!cur) return;
    const t = setInterval(() => {
      setLeft((s) => {
        if (s <= 1) {
          clearInterval(t);
          if (navigator.onLine) submit(curRef.current?.kind === "written" && answerRef.current.trim() ? answerRef.current : null);
          return 0;
        }
        return s - 1;
      });
      setTotalLeft((s) => (s == null ? null : Math.max(0, s - 1)));
    }, 1000);
    return () => clearInterval(t);
  }, [cur, submit]);

  if (error && !cur) return <div className="notice bad">{error}</div>;
  if (!cur) return <p className="center-note">Loading the quiz…</p>;

  const low = left <= 10;
  return (
    <div className="quiz-runner">
      <div className="quiz-bar">
        <span>
          Item <strong>{cur.index + 1}</strong> of {cur.count}
        </span>
        <span className={`quiz-timer ${low ? "low" : ""}`} aria-live="polite">
          {clock(left)}
        </span>
        {totalLeft != null && <span className="small muted">Quiz: {clock(totalLeft)}</span>}
        <span className={`pill ${leaves ? "warn" : ""}`}>
          Leaves {leaves}/{cur.max_leaves}
        </span>
      </div>
      <div className="progress" aria-hidden="true" style={{ margin: ".5rem 0 1rem" }}>
        <div style={{ width: `${(cur.index / cur.count) * 100}%` }} />
      </div>
      {!online && <div className="notice bad">You&apos;re offline. Reconnect to continue; time offline counts as leaving the quiz.</div>}
      {warn && <div className="notice info small">{warn}</div>}
      <div className="card quiz-item">
        {cur.trap && (
          <span className="trap" aria-hidden="true">
            {cur.trap}
          </span>
        )}
        <div className="small muted" style={{ marginBottom: ".4rem" }}>
          {cur.points} point{cur.points === 1 ? "" : "s"}
        </div>
        <div className="lesson-body">
          <Markdown>{cur.prompt}</Markdown>
        </div>
        {cur.kind === "mc" ? (
          <div className="choices" role="radiogroup">
            {cur.choices.map((c, i) => (
              <label key={i} className={`choice ${answer === String(i) ? "picked" : ""}`}>
                <input type="radio" name={`item-${cur.index}`} checked={answer === String(i)} onChange={() => setAnswer(String(i))} />
                <span className="choice-letter">{String.fromCharCode(65 + i)}</span>
                <span>
                  <Markdown>{c}</Markdown>
                </span>
              </label>
            ))}
          </div>
        ) : cur.kind === "written" ? (
          <div className="mt">
            <textarea
              className="written-answer"
              value={answer}
              maxLength={4000}
              onChange={(e) => {
                setAnswer(e.target.value);
                answerRef.current = e.target.value;
              }}
              placeholder="Type your answer"
              aria-label="Your answer"
              autoComplete="off"
              spellCheck
            />
            <div className="hint spread">
              <span>Checked overnight; your teacher confirms the score. What you&apos;ve typed is sent when the time runs out.</span>
              <span>{answer.length}/4000</span>
            </div>
          </div>
        ) : (
          <div className="row mt">
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              placeholder="Your answer"
              style={{ maxWidth: 220 }}
              aria-label="Your answer"
              onKeyDown={(e) => e.key === "Enter" && answer.trim() && submit(answer.trim())}
            />
            {cur.unit && <span>{cur.unit}</span>}
          </div>
        )}
      </div>
      {error && <div className="notice bad">{error}</div>}
      <div className="row mt">
        <button className="btn btn-accent" disabled={busy || !online || !answer.trim()} onClick={() => submit(cur.kind === "written" ? answer : answer.trim())}>
          {busy ? "Sending…" : cur.index + 1 === cur.count ? "Submit last answer" : "Next →"}
        </button>
        <span className="small muted">You can&apos;t go back to earlier items.</span>
      </div>
    </div>
  );
}

function ResultView({ sessionId }: { sessionId: string }) {
  const [r, setR] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    supabase()
      .rpc("hasa_quiz_results", { p_session: sessionId })
      .then(({ data, error: err }) => (err ? setError(friendlyError(err)) : setR(data)));
  }, [sessionId]);
  if (error) return <div className="notice bad">{error}</div>;
  if (!r) return <p className="muted">Loading your result…</p>;
  if (!r.done) return null;
  return (
    <section className="card mt">
      <h2 style={{ marginBottom: ".2rem" }}>
        Score: {r.score} / {r.total}
      </h2>
      <p className="muted" style={{ margin: 0 }}>
        {ended[r.finalized_by] ?? ""}
      </p>
      {!!r.written_pending && (
        <div className="notice info small mt">
          {r.written_pending === 1 ? "1 written answer is" : `${r.written_pending} written answers are`} waiting to be checked, so this score
          counts {r.written_pending === 1 ? "it" : "them"} as 0 for now. Answers are checked overnight and your teacher confirms the score; check back
          tomorrow.
        </div>
      )}
      {r.review ? (
        <div className="mt">
          {r.review.map((it) => (
            <div key={it.i} className="review-item">
              <div className="spread small">
                <strong>Item {it.i + 1}</strong>
                {it.kind === "written" ? (
                  it.status === "confirmed" ? (
                    <span className={`pill ${it.awarded ? "on" : "warn"}`}>
                      {it.awarded} / {it.points}
                    </span>
                  ) : (
                    <span className="pill">Being checked</span>
                  )
                ) : (
                  <span className={`pill ${it.correct ? "on" : "warn"}`}>{it.correct ? `+${it.points}` : "0"}</span>
                )}
              </div>
              <Markdown>{it.prompt}</Markdown>
              {it.kind === "mc" ? (
                <ol type="A" style={{ margin: 0, paddingLeft: "1.4rem" }}>
                  {it.choices.map((c, k) => (
                    <li key={k} style={{ fontWeight: k === it.key ? 700 : 400, color: k === it.key ? "var(--teal)" : String(k) === it.answer ? "var(--danger)" : undefined }}>
                      {c}
                      {k === it.key ? " ✓" : String(k) === it.answer ? " (your answer)" : ""}
                    </li>
                  ))}
                </ol>
              ) : it.kind === "written" ? (
                <div className="small written-review">
                  <div className="written-mine">{it.answer?.trim() ? it.answer : "—"}</div>
                  {it.status === "confirmed" && (it.note || it.suggested_reason) && (
                    <p style={{ margin: ".3rem 0 0" }}>
                      <strong>Feedback:</strong> {it.note || it.suggested_reason}
                    </p>
                  )}
                  {typeof it.key === "object" && it.key.model && (
                    <p style={{ margin: ".3rem 0 0" }}>
                      <strong>Model answer:</strong> {it.key.model}
                    </p>
                  )}
                </div>
              ) : (
                <p className="small" style={{ margin: 0 }}>
                  Your answer: <strong>{it.answer ?? "—"}</strong> · correct: {typeof it.key === "object" ? `${it.key.value} ${it.key.unit ?? ""}` : ""}
                </p>
              )}
              {it.explanation && (
                <div className="small muted">
                  <Markdown>{it.explanation}</Markdown>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="small muted mt">Your teacher will release the answers later.</p>
      )}
    </section>
  );
}

function QuizPage() {
  const { id, quizId } = useParams<{ id: string; quizId: string }>();
  const [info, setInfo] = useState<QuizListItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<string | null>(null);
  const [finished, setFinished] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error: err } = await supabase().rpc("hasa_quiz_student_list", { p_course: id });
    if (err) setError(friendlyError(err));
    setInfo(((data as QuizListItem[] | null) ?? []).find((q) => q.id === quizId) ?? null);
    setLoading(false);
  }, [id, quizId]);

  useEffect(() => {
    load();
  }, [load]);

  async function start() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase().rpc("hasa_quiz_start", { p_quiz: quizId });
    setBusy(false);
    if (err) return setError(friendlyError(err));
    setSession(data as string);
  }

  if (loading) return <div className="center-note">Loading…</div>;
  if (!info)
    return (
      <div className="narrow card">
        <h1>Quiz not available</h1>
        <p>{error ?? "This quiz isn't published, or you're not in this course."}</p>
        <Link className="btn btn-ghost" href={`/c/${id}`}>
          Back to the course
        </Link>
      </div>
    );

  if (session && !finished)
    return (
      <div className="reading">
        <Runner
          sessionId={session}
          onDone={() => {
            setFinished(session);
            setSession(null);
            load();
          }}
        />
      </div>
    );

  const st = quizStatus(info);
  const canStart = !!info.in_progress || st.label === "Open";
  return (
    <div className="reading">
      <Link href={`/c/${id}`} className="small">
        ← Back to the course
      </Link>
      <h1 className="mt">{info.title}</h1>
      <p className="muted">
        Covers: {info.from}
        {info.to && info.to !== info.from ? ` → ${info.to}` : ""}
      </p>
      {finished && <ResultView sessionId={finished} />}
      {!finished && info.last_session && <ResultView sessionId={info.last_session} />}
      <section className="card mt">
        <h3>Before you start</h3>
        <ul>
          <li>
            <strong>{info.item_count}</strong> items, one at a time. You can&apos;t go back.
          </li>
          <li>
            Each item has its own timer (<strong>{info.item_seconds} seconds</strong>
            {info.time_limit_minutes ? `, and the whole quiz has ${info.time_limit_minutes} minutes` : ""}). When it runs out, the quiz moves on.
          </li>
          <li>
            Stay on this page. Switching tabs or apps, going offline, or reopening the quiz counts as <strong>leaving</strong>. You may leave up to{" "}
            <strong>{info.max_leaves}</strong> time{info.max_leaves === 1 ? "" : "s"}; one more ends your attempt.
          </li>
          <li>Have your calculator, pen and paper ready before you press Start.</li>
        </ul>
        <p className="small muted">
          Attempts left: <strong>{Math.max(0, info.attempts_left)}</strong>
          {info.closes_at ? ` · closes ${new Date(info.closes_at).toLocaleString()}` : ""}
        </p>
        {error && <div className="notice bad">{error}</div>}
        {canStart ? (
          <button className="btn btn-accent" onClick={start} disabled={busy}>
            {busy ? "Starting…" : info.in_progress ? "Resume quiz (counts as a leave)" : "Start quiz"}
          </button>
        ) : (
          <span className={`pill ${st.tone}`}>{st.label}</span>
        )}
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <RequireAuth>
      <QuizPage />
    </RequireAuth>
  );
}
