"use client";

// Make a lesson with AI (bring-your-own-AI): build a prompt → teacher runs it in their own AI chat → paste the answer →
// check → preview → import as draft lessons + switched-off questions. No AI is called from Hasa. See PLAN-ai-lessons.md.

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { RequireAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";
import { copyText } from "@/lib/dialog";
import LessonBlocks, { Markdown } from "@/components/LessonBlocks";
import type { Course, Week } from "@/lib/types";
import { buildPrompt, parseLessonText, toQuestionRow, type CourseLevel, type ParseResult, type PromptOptions } from "@/lib/lessonFormat";

const LEVELS: { v: CourseLevel; label: string }[] = [
  { v: "college", label: "College / University" },
  { v: "jhs", label: "Junior High School" },
  { v: "shs", label: "Senior High School" },
];

interface Imported {
  lessonId: string;
  title: string;
  questions: number;
}

function AiLesson() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const draftKey = `hasa.aiLesson.${id}`;

  const [course, setCourse] = useState<Course | null>(null);
  const [weeks, setWeeks] = useState<Week[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [weekId, setWeekId] = useState<string>(params.get("week") ?? "");
  const [opts, setOpts] = useState<PromptOptions>({
    subject: "",
    level: "college",
    gradeLevel: "",
    topic: "",
    language: "English",
    lessons: 1,
    questionsPerLesson: 5,
    numericShare: "some",
  });
  const [copied, setCopied] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);

  const [pasted, setPasted] = useState("");
  const [result, setResult] = useState<ParseResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imported, setImported] = useState<Imported[] | null>(null);
  const [partial, setPartial] = useState<string | null>(null);

  // Keep the pasted answer and settings if the page is reloaded (a lost paste means re-running the AI).
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(draftKey) || "null");
      if (saved?.pasted) setPasted(saved.pasted);
      if (saved?.opts) setOpts((o) => ({ ...o, ...saved.opts }));
    } catch {}
  }, [draftKey]);
  useEffect(() => {
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({ pasted, opts }));
    } catch {}
  }, [draftKey, pasted, opts]);

  const load = useCallback(async () => {
    const sb = supabase();
    const [c, w, t] = await Promise.all([
      sb.from("hasa_courses").select("*").eq("id", id).maybeSingle(),
      sb.from("hasa_weeks").select("*").eq("course_id", id).order("number"),
      sb.rpc("hasa_is_teacher_of", { p_course: id }),
    ]);
    if (c.error || !c.data) return setLoadError(c.error ? friendlyError(c.error) : "Course not found, or you can't edit it.");
    if (t.error || t.data !== true) return setLoadError("Only this course's teachers can add lessons to it.");
    if (w.error) return setLoadError(friendlyError(w.error));
    setCourse(c.data as Course);
    setWeeks((w.data as Week[]) ?? []);
    setOpts((o) => ({ ...o, subject: o.subject || (c.data as Course).title, level: (c.data as Course).level ?? o.level }));
    setWeekId((cur) => cur || ((w.data as Week[])?.[0]?.id ?? ""));
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const prompt = useMemo(() => buildPrompt({ ...opts, subject: opts.subject.trim() || course?.title || "the subject", topic: opts.topic.trim() || "the topic in the attached material" }), [opts, course]);
  const set = <K extends keyof PromptOptions>(k: K, v: PromptOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));

  async function copyPrompt() {
    const ok = await copyText(prompt);
    setCopied(ok);
    if (!ok) setShowPrompt(true);
    setTimeout(() => setCopied(false), 2500);
  }

  function check(text = pasted) {
    setImported(null);
    setPartial(null);
    setError(null);
    setResult(text.trim() ? parseLessonText(text) : null);
  }

  async function onFile(f: File) {
    if (f.size > 1_000_000) return setError("That file is over 1 MB. Paste the text instead.");
    if (!/\.(txt|md|markdown)$/i.test(f.name) && f.type && !f.type.startsWith("text/")) return setError("Open a .txt or .md file, or paste the AI's answer instead.");
    const text = await f.text();
    setPasted(text);
    check(text);
  }

  async function doImport() {
    if (!result?.ok || !weekId || busy) return;
    setBusy(true);
    setError(null);
    setPartial(null);
    const sb = supabase();
    const done: Imported[] = [];
    try {
      const { data: existing, error: e1 } = await sb.from("hasa_lessons").select("position").eq("week_id", weekId);
      if (e1) throw e1;
      let pos = existing?.length ? Math.max(...existing.map((l: { position: number }) => l.position)) + 1 : 0;
      for (const L of result.lessons) {
        const { data, error: e2 } = await sb
          .from("hasa_lessons")
          .insert({ week_id: weekId, course_id: id, position: pos, title: L.title, blocks: L.blocks, published: false })
          .select("id")
          .single();
        if (e2) throw e2;
        pos += 1;
        const entry: Imported = { lessonId: data!.id, title: L.title, questions: 0 };
        done.push(entry);
        if (L.questions.length) {
          const { error: e3 } = await sb.from("hasa_questions").insert(L.questions.map((q) => toQuestionRow(q, id, data!.id)));
          if (e3) throw e3;
          entry.questions = L.questions.length;
        }
      }
      setImported(done);
      setPasted("");
      setResult(null);
    } catch (err) {
      setError(friendlyError(err));
      if (done.length) {
        setImported(done);
        setPartial(`Stopped partway: ${done.length} of ${result.lessons.length} lesson(s) were added before the error (listed below, as drafts). Fix the problem and import only the remaining lessons, or remove the added ones from Weeks & lessons.`);
      }
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <div className="reading"><p className="error">{loadError}</p><Link href="/dashboard">← My courses</Link></div>;
  if (!course) return <div className="reading"><p className="muted">Loading…</p></div>;

  const errors = result?.issues.filter((i) => i.level === "error") ?? [];
  const warnings = result?.issues.filter((i) => i.level === "warning") ?? [];
  const totalQ = result?.lessons.reduce((n, l) => n + l.questions.length, 0) ?? 0;

  return (
    <div className="reading ai-lesson">
      <p><Link href={`/c/${id}`}>← {course.code}</Link></p>
      <h1>Make a lesson with AI</h1>
      <p className="muted">
        Use the AI chat you already have (ChatGPT, Gemini, Claude). Hasa gives you the instructions; you add your own material; Hasa
        turns the answer into draft lessons and quiz questions for you to review. Hasa doesn&apos;t send your material anywhere.
      </p>

      <section className="card">
        <h2>1. Describe the lesson</h2>
        <div className="grid-2">
          <label>Add to
            <select value={weekId} onChange={(e) => setWeekId(e.target.value)}>
              {weeks.length === 0 && <option value="">No weeks yet — add one in Weeks &amp; lessons</option>}
              {weeks.map((w) => <option key={w.id} value={w.id}>Week {w.number}{w.title ? ` — ${w.title}` : ""}</option>)}
            </select>
          </label>
          <label>Students
            <select value={opts.level} onChange={(e) => set("level", e.target.value as CourseLevel)}>
              {LEVELS.map((l) => <option key={l.v} value={l.v}>{l.label}</option>)}
            </select>
          </label>
          <label>Subject
            <input value={opts.subject} maxLength={120} onChange={(e) => set("subject", e.target.value)} placeholder="e.g. Science 8" />
          </label>
          <label>{opts.level === "college" ? "Year level (optional)" : "Grade (optional)"}
            <input value={opts.gradeLevel} maxLength={40} onChange={(e) => set("gradeLevel", e.target.value)} placeholder={opts.level === "college" ? "e.g. 2nd year" : "e.g. Grade 8"} />
          </label>
          <label className="span-2">Topic
            <input value={opts.topic} maxLength={200} onChange={(e) => set("topic", e.target.value)} placeholder="e.g. Photosynthesis — light and dark reactions" />
          </label>
          <label>Language
            <select value={opts.language} onChange={(e) => set("language", e.target.value as PromptOptions["language"])}>
              <option>English</option><option>Filipino</option><option>Taglish</option>
            </select>
          </label>
          <label>Number of lessons
            <input type="number" min={1} max={5} value={opts.lessons} onChange={(e) => set("lessons", Math.min(5, Math.max(1, Number(e.target.value) || 1)))} />
          </label>
          <label>Questions per lesson
            <input type="number" min={0} max={15} value={opts.questionsPerLesson} onChange={(e) => set("questionsPerLesson", Math.min(15, Math.max(0, Number(e.target.value) || 0)))} />
          </label>
          <label>Computation questions
            <select value={opts.numericShare} onChange={(e) => set("numericShare", e.target.value as PromptOptions["numericShare"])}>
              <option value="none">None (multiple choice only)</option>
              <option value="some">Some, where there are calculations</option>
              <option value="mostly">Mostly</option>
            </select>
          </label>
        </div>
      </section>

      <section className="card">
        <h2>2. Copy the instructions into your AI</h2>
        <ol className="steps-list">
          <li>Press <b>Copy instructions</b> and paste them into a new chat in ChatGPT, Gemini or Claude.</li>
          <li>Right after them, attach or paste <b>your</b> material: your lesson plan, module pages or notes.</li>
          <li>Send it, then copy the AI&apos;s whole answer.</li>
        </ol>
        <div className="row">
          <button className="btn" onClick={copyPrompt}>{copied ? "Copied ✓" : "Copy instructions"}</button>
          <button className="btn btn-ghost btn-small" onClick={() => setShowPrompt((s) => !s)}>{showPrompt ? "Hide" : "Show"} the instructions</button>
        </div>
        {showPrompt && <textarea readOnly className="prompt-box" value={prompt} onFocus={(e) => e.currentTarget.select()} />}
        <p className="small muted">Long material? Make one lesson at a time; AI chats do better with shorter jobs. Only use material you&apos;re allowed to use.</p>
      </section>

      <section className="card">
        <h2>3. Paste the AI&apos;s answer</h2>
        <textarea
          className="paste-box"
          value={pasted}
          onChange={(e) => { setPasted(e.target.value); setResult(null); }}
          placeholder={"Paste here. It should start with a line like\n=== LESSON: Your lesson title ==="}
        />
        <div className="row">
          <button className="btn" disabled={!pasted.trim()} onClick={() => check()}>Check</button>
          <label className="btn btn-ghost btn-small" style={{ margin: 0 }}>
            Or open a .txt file
            <input type="file" accept=".txt,.md,text/plain,text/markdown" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
          </label>
          {pasted && <button className="btn btn-ghost btn-small" onClick={() => { setPasted(""); setResult(null); }}>Clear</button>}
        </div>
      </section>

      {error && <p className="error">{error}</p>}
      {partial && <p className="error">{partial}</p>}

      {imported && (
        <section className="card ok-box">
          <h2>{partial ? "Added before the error" : "Imported as drafts"}</h2>
          <ul>
            {imported.map((x) => (
              <li key={x.lessonId}>
                <Link href={`/c/${id}/edit/${x.lessonId}`}>{x.title}</Link> — {x.questions} question{x.questions === 1 ? "" : "s"}
              </li>
            ))}
          </ul>
          <p className="small">
            Nothing is visible to students yet. Open each lesson, upload any pictures it asks for, remove the yellow &quot;Teacher check&quot; boxes
            once you&apos;ve checked them, then publish. Switch the questions on in the <Link href={`/c/${id}?tab=bank`}>Question bank</Link> after
            checking the answer keys.
          </p>
        </section>
      )}

      {result && (
        <section className="card">
          <h2>4. Check and import</h2>
          {errors.length > 0 && (
            <div className="issues errors">
              <b>{errors.length} problem{errors.length === 1 ? "" : "s"} to fix before importing</b> — fix them in the box above (or ask the AI to fix them), then press Check again.
              <ul>{errors.map((i, k) => <li key={k}>{i.line ? <span className="line">Line {i.line}</span> : null} {i.message}</li>)}</ul>
            </div>
          )}
          {warnings.length > 0 && (
            <div className="issues warnings">
              <b>{warnings.length} note{warnings.length === 1 ? "" : "s"}</b>
              <ul>{warnings.map((i, k) => <li key={k}>{i.line ? <span className="line">Line {i.line}</span> : null} {i.message}</li>)}</ul>
            </div>
          )}
          {result.lessons.length > 0 && (
            <>
              <p>
                <b>{result.lessons.length}</b> lesson{result.lessons.length === 1 ? "" : "s"} and <b>{totalQ}</b> question{totalQ === 1 ? "" : "s"} found.
                {result.ok ? " Preview below." : " Fix the problems above to import."}
              </p>
              <div className="row">
                <button className="btn" disabled={!result.ok || !weekId || busy} onClick={doImport}>
                  {busy ? "Importing…" : `Import into ${weeks.find((w) => w.id === weekId) ? `Week ${weeks.find((w) => w.id === weekId)!.number}` : "a week"} as drafts`}
                </button>
                {!weekId && <span className="small error">Add a week first.</span>}
              </div>
              {result.lessons.map((L, li) => (
                <details key={li} className="preview" open={li === 0}>
                  <summary>
                    {L.title} <span className="muted small">— {L.blocks.length} block{L.blocks.length === 1 ? "" : "s"}, {L.questions.length} question{L.questions.length === 1 ? "" : "s"}{L.checks ? `, ${L.checks} to check` : ""}</span>
                  </summary>
                  <div className="lesson-body"><LessonBlocks blocks={L.blocks} /></div>
                  {L.blocks.some((b) => b.type === "image") && <p className="small muted">This lesson has picture placeholders; upload the pictures after importing.</p>}
                  {L.questions.length > 0 && (
                    <ol className="q-preview">
                      {L.questions.map((q, qi) => (
                        <li key={qi}>
                          <Markdown>{q.prompt}</Markdown>
                          {q.kind === "mc" ? (
                            <ul className="choices">
                              {q.choices.map((c, ci) => (
                                <li key={ci} className={ci === q.correct.index ? "key" : ""}>
                                  {String.fromCharCode(65 + ci)}) {c} {ci === q.correct.index && <b>← answer key</b>}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="key">
                              Answer key: <b>{q.correct.value}</b> {q.correct.unit ?? ""} (accepts ±{q.correct.tol}{q.correct.tol_type === "pct" ? "%" : ` ${q.correct.unit ?? ""}`})
                            </p>
                          )}
                          {q.explanation && <div className="small muted"><Markdown>{q.explanation}</Markdown></div>}
                        </li>
                      ))}
                    </ol>
                  )}
                </details>
              ))}
            </>
          )}
        </section>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <RequireAuth>
      <Suspense fallback={<div className="center-note">Loading…</div>}>
        <AiLesson />
      </Suspense>
    </RequireAuth>
  );
}
