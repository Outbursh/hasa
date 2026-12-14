"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase, friendlyError } from "@/lib/supabase";
import { Markdown } from "@/components/LessonBlocks";
import { quizStatus, type QuizListItem } from "@/components/course/StudentQuizzes";

interface PracticeItem {
  id: string;
  kind: "mc" | "numeric";
  prompt: string;
  choices: string[];
  unit: string | null;
}
interface CheckResult {
  correct: boolean;
  key: number | { value: number; unit: string | null };
  explanation: string | null;
}

const LETTERS = "ABCDEF";

function PracticeQuestion({ item, n }: { item: PracticeItem; n: number }) {
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    if (!answer.trim() || busy) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await supabase().rpc("hasa_practice_check", { p_question: item.id, p_answer: answer.trim() });
    setBusy(false);
    if (err) setError(friendlyError(err));
    else setResult(data as CheckResult);
  }

  const keyText =
    result == null
      ? ""
      : typeof result.key === "number"
        ? `${LETTERS[result.key] ?? "?"}. ${item.choices[result.key] ?? ""}`
        : `${result.key.value}${result.key.unit ? ` ${result.key.unit}` : ""}`;

  return (
    <div className="practice-item">
      <div className="small muted">Question {n}</div>
      <Markdown>{item.prompt}</Markdown>
      {item.kind === "mc" ? (
        <div className="choices" role="radiogroup" aria-label={`Question ${n} choices`}>
          {item.choices.map((c, i) => (
            <label key={i} className={`choice ${answer === String(i) ? "picked" : ""}`}>
              <input type="radio" name={`p-${item.id}`} checked={answer === String(i)} disabled={!!result} onChange={() => setAnswer(String(i))} />
              <span className="choice-letter">{LETTERS[i]}</span>
              <span>
                <Markdown>{c}</Markdown>
              </span>
            </label>
          ))}
        </div>
      ) : (
        <div className="row">
          <input
            type="text"
            inputMode="decimal"
            value={answer}
            disabled={!!result}
            placeholder="Your answer"
            aria-label={`Answer to question ${n}`}
            onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && check()}
            style={{ maxWidth: 180 }}
          />
          {item.unit && <span>{item.unit}</span>}
        </div>
      )}
      {!result ? (
        <div className="row mt">
          <button type="button" className="btn btn-small" disabled={!answer.trim() || busy} onClick={check}>
            {busy ? "Checking…" : "Check"}
          </button>
          {error && <span className="small" style={{ color: "var(--danger)" }}>{error}</span>}
        </div>
      ) : (
        <div className={`result ${result.correct ? "ok" : "no"}`} aria-live="polite">
          <strong>{result.correct ? "Correct!" : "Not quite."}</strong> Answer: {keyText}
          {result.explanation && (
            <div className="mt">
              <Markdown>{result.explanation}</Markdown>
            </div>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-small mt"
            onClick={() => {
              setResult(null);
              setAnswer("");
            }}
          >
            Try again
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * End of a lesson: the lesson's practice questions (ungraded, answer shown after trying) and the published graded
 * quizzes whose lesson range includes this lesson. Shows nothing if there are neither (or before migration 0012).
 */
export default function LessonPractice({ courseId, lessonId }: { courseId: string; lessonId: string }) {
  const [items, setItems] = useState<PracticeItem[]>([]);
  const [quizzes, setQuizzes] = useState<QuizListItem[]>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      const sb = supabase();
      const [p, lq] = await Promise.all([
        sb.rpc("hasa_lesson_practice", { p_lesson: lessonId }),
        sb.rpc("hasa_lesson_quizzes", { p_lesson: lessonId }),
      ]);
      if (!active) return;
      setItems(p.error ? [] : ((p.data as PracticeItem[] | null) ?? []));
      const ids = lq.error ? [] : ((lq.data as string[] | null) ?? []);
      if (!ids.length) {
        setQuizzes([]);
        return;
      }
      const all = await sb.rpc("hasa_quiz_student_list", { p_course: courseId });
      if (!active) return;
      setQuizzes(((all.data as QuizListItem[] | null) ?? []).filter((q) => ids.includes(q.id)));
    })();
    return () => {
      active = false;
    };
  }, [courseId, lessonId]);

  if (!items.length && !quizzes.length) return null;
  return (
    <section className="practice" aria-label="Practice and quizzes for this lesson">
      {items.length > 0 && (
        <>
          <h2 style={{ marginBottom: ".2rem" }}>Check yourself</h2>
          <p className="small muted" style={{ marginTop: 0 }}>
            Practice only: these aren&apos;t graded. Try each one, then check your answer.
          </p>
          {items.map((it, i) => (
            <PracticeQuestion key={it.id} item={it} n={i + 1} />
          ))}
        </>
      )}
      {quizzes.length > 0 && (
        <>
          <h2 className="mt-lg" style={{ marginBottom: ".2rem" }}>
            Quiz on this lesson
          </h2>
          <div className="card" style={{ padding: 0 }}>
          {quizzes.map((q) => {
            const st = quizStatus(q);
            return (
              <div key={q.id} className="lesson-row">
                <div>
                  <Link href={`/c/${courseId}/quiz/${q.id}`}>{q.title}</Link>
                  <div className="small muted">
                    {q.from}
                    {q.to && q.to !== q.from ? ` → ${q.to}` : ""} · {q.item_count} items
                  </div>
                </div>
                <div className="row">
                  {q.best != null && (
                    <span className="small">
                      Best: <strong>{q.best}</strong>/{q.total}
                    </span>
                  )}
                  <span className={`pill ${st.tone}`}>{st.label}</span>
                </div>
              </div>
            );
          })}
          </div>
        </>
      )}
    </section>
  );
}
