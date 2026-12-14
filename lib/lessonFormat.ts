// Hasa Lesson Format v1: the plain-text format teachers get from their own AI (ChatGPT, Gemini, Claude) and paste into Hasa.
// Spec for people: docs/hasa-lesson-format.md. Tests: scripts/test-lesson-format.ts (node scripts/test-lesson-format.ts).
//
// Design rules
// - Forgiving where AI chats vary (code fences, **bold** markers, "Lesson 1:" vs "LESSON -", "B) x *" vs "ANSWER: B").
// - Strict only where meaning would be lost: no right answer, numeric answer that isn't a number, question with no lesson.
// - Never invents content. Problems come back as issues with the line number and how to fix them.
// - Self-contained (type-only imports) so it runs in the browser and in plain Node for tests.

import type { Block } from "./types";

export type QuestionKind = "mc" | "numeric";

export interface ParsedQuestion {
  kind: QuestionKind;
  prompt: string;
  choices: string[];
  correct: { index?: number; value?: number; tol?: number; tol_type?: "pct" | "abs"; unit?: string };
  explanation: string | null;
  points: number;
  seconds: number | null;
  line: number;
}

export interface ParsedLesson {
  title: string;
  blocks: Block[];
  questions: ParsedQuestion[];
  line: number;
  checks: number; // [CHECK: …] notes the AI left for the teacher
}

export interface Issue {
  line: number; // 1-based line in the pasted text; 0 = whole text
  level: "error" | "warning";
  message: string;
}

export interface ParseResult {
  lessons: ParsedLesson[];
  issues: Issue[];
  ok: boolean; // no errors (warnings allowed)
}

const LIMITS = { title: 150, prompt: 4000, choice: 500, explanation: 4000, choicesMin: 2, choicesMax: 6 };

let blockSeq = 0;
function bid(): string {
  blockSeq += 1;
  return `imp${Date.now().toString(36).slice(-4)}${blockSeq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Strip wrappers AI chats add around a whole line: **bold**, __bold__, leading/trailing spaces. */
function unwrap(line: string): string {
  let s = line.trim();
  for (let i = 0; i < 2; i++) {
    const m = s.match(/^(\*\*|__)(.*)\1$/);
    if (m) s = m[2].trim();
  }
  // a bold label at the start: "**Explanation:** text" or "**Answer**: B"
  s = s.replace(/^(\*\*|__)([^*_]{1,40}?)\1\s*/, "$2 ").replace(/^([A-Za-z ]{1,40}?)\s+:/, "$1:").trim();
  return s;
}

const HEADER = /^(?:#{1,4}\s*)?={2,}\s*(LESSON|QUESTION|ITEM)\b\s*(?:\d+\s*)?[:\-–—.]?\s*(.*?)\s*=*\s*$/i;
const HEADER_LOOSE = /^#{1,4}\s*(LESSON|QUESTION)\s*(?:\d+\s*)?[:\-–—.]\s*(.*)$/i;

function parseNumber(raw: string): { value: number; rest: string } | null {
  let s = raw.trim().replace(/[−–]/g, "-").replace(/(\d)[,\s](?=\d{3}\b)/g, "$1");
  // 1.2 × 10^3, 1.2 x 10^-3, 1.2×10⁻³ is too exotic; superscripts are not handled
  const sci = s.match(/^(-?\d+(?:\.\d+)?)\s*[x×*]\s*10\s*\^\s*\(?\s*(-?\d+)\s*\)?(.*)$/i);
  if (sci) return { value: parseFloat(sci[1]) * Math.pow(10, parseInt(sci[2], 10)), rest: sci[3].trim() };
  const m = s.match(/^(-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)(.*)$/i);
  if (!m) return null;
  const v = parseFloat(m[1]);
  if (!Number.isFinite(v)) return null;
  if (/^[\/÷:]\s*\d/.test(m[2].trim())) return null; // 1/3, 2:5 — fractions and ratios must be written as decimals
  return { value: v, rest: m[2].trim() };
}

interface Section {
  type: "lesson" | "question";
  title: string;
  line: number;
  body: { text: string; line: number }[];
}

export function parseLessonText(input: string): ParseResult {
  const issues: Issue[] = [];
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const sections: Section[] = [];
  let preamble = 0;

  lines.forEach((rawLine, i) => {
    const n = i + 1;
    const trimmed = rawLine.trim();
    if (/^```[\w-]*$/.test(trimmed)) return; // code fences around the whole answer
    const u = unwrap(rawLine);
    const h = u.match(HEADER) || u.match(HEADER_LOOSE);
    if (h) {
      const kind = h[1].toUpperCase() === "LESSON" ? "lesson" : "question";
      sections.push({ type: kind, title: (h[2] || "").replace(/=+$/, "").trim(), line: n, body: [] });
      return;
    }
    if (sections.length === 0) {
      if (trimmed) preamble += 1;
      return;
    }
    sections[sections.length - 1].body.push({ text: rawLine.replace(/\s+$/, ""), line: n });
  });

  if (sections.length === 0) {
    issues.push({ line: 0, level: "error", message: "No lessons found. Each lesson must start with a line like  === LESSON: Title ===  (copy the prompt from Hasa into your AI so it uses this format)." });
    return { lessons: [], issues, ok: false };
  }
  if (preamble > 0) issues.push({ line: 1, level: "warning", message: `Skipped ${preamble} line(s) before the first === LESSON === (usually the AI's greeting).` });

  const lessons: ParsedLesson[] = [];
  for (const s of sections) {
    if (s.type === "lesson") {
      lessons.push(parseLesson(s, issues));
    } else {
      const q = parseQuestion(s, issues);
      if (!lessons.length) {
        issues.push({ line: s.line, level: "error", message: "This question comes before any === LESSON ===. Put each question after the lesson it belongs to." });
        continue;
      }
      if (q) lessons[lessons.length - 1].questions.push(q);
    }
  }
  return { lessons, issues, ok: !issues.some((x) => x.level === "error") };
}

function parseLesson(s: Section, issues: Issue[]): ParsedLesson {
  let title = s.title.replace(/^["“]|["”]$/g, "").trim();
  if (!title) {
    issues.push({ line: s.line, level: "warning", message: "Lesson has no title; it was named \"Untitled lesson\". Add one after LESSON:" });
    title = "Untitled lesson";
  }
  if (title.length > LIMITS.title) {
    issues.push({ line: s.line, level: "warning", message: `Lesson title is long and was shortened to ${LIMITS.title} characters.` });
    title = title.slice(0, LIMITS.title).trim();
  }
  const blocks: Block[] = [];
  let text: string[] = [];
  let checks = 0;
  const flushText = () => {
    const md = text.join("\n").replace(/^\n+|\n+$/g, "").replace(/\n{3,}/g, "\n\n");
    if (md.trim()) blocks.push({ id: bid(), type: "text", md });
    text = [];
  };

  const body = s.body;
  for (let i = 0; i < body.length; i++) {
    const { text: raw, line } = body[i];
    const t = raw.trim();
    const u = unwrap(raw);

    if (!t) {
      text.push("");
      continue;
    }
    // [IMAGE: …] / [PICTURE: …] / [FIGURE: …] / [DIAGRAM: …]
    let m = u.match(/^\[(IMAGE|PICTURE|FIGURE|DIAGRAM|PHOTO)\s*:\s*(.+?)\]\.?$/i);
    if (m) {
      flushText();
      const d = m[2].trim();
      blocks.push({ id: bid(), type: "image", url: "", alt: d, caption: d });
      continue;
    }
    // [CHECK: …] — something the AI wasn't sure about; becomes a warning box for the teacher to resolve before publishing
    m = u.match(/^\[(CHECK|VERIFY|TEACHER CHECK)\s*:\s*(.+?)\]\.?$/i);
    if (m) {
      flushText();
      checks += 1;
      blocks.push({ id: bid(), type: "callout", tone: "warning", md: `**Teacher check (remove before publishing):** ${m[2].trim()}` });
      issues.push({ line, level: "warning", message: `The AI asked you to check something: "${m[2].trim().slice(0, 80)}". It's in the lesson as a warning box.` });
      continue;
    }
    // headings
    m = t.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (m) {
      flushText();
      blocks.push({ id: bid(), type: "heading", level: m[1].length >= 3 ? 3 : 2, text: unwrap(m[2]) });
      continue;
    }
    // divider
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      flushText();
      blocks.push({ id: bid(), type: "divider" });
      continue;
    }
    // display math: $$ … $$ or \[ … \] (one line or several)
    if (t.startsWith("$$") || t.startsWith("\\[")) {
      const close = t.startsWith("$$") ? "$$" : "\\]";
      let latex = t.slice(2);
      let j = i;
      if (!(latex.trim().endsWith(close) && latex.trim().length >= close.length)) {
        const parts = [latex];
        while (j + 1 < body.length) {
          j += 1;
          const nt = body[j].text.trim();
          parts.push(nt);
          if (nt.endsWith(close)) break;
        }
        latex = parts.join("\n");
        if (!latex.trim().endsWith(close)) issues.push({ line, level: "warning", message: `Equation started with ${t.startsWith("$$") ? "$$" : "\\["} but never closed; everything after it was used as the equation.` });
      }
      latex = latex.trim();
      if (latex.endsWith(close)) latex = latex.slice(0, -close.length);
      latex = latex.trim();
      i = j;
      if (latex) {
        flushText();
        blocks.push({ id: bid(), type: "equation", latex });
      }
      continue;
    }
    // callouts: > TIP: …, > NOTE: …, > WARNING: …  (following > lines continue the box)
    // hidden answers: > ANSWER: …, > SOLUTION: …, > ANSWER 3: …  → a fold-out block the student opens by tapping
    m = t.match(/^>\s?(.*)$/);
    if (m) {
      flushText();
      const first = unwrap(m[1]);
      const ans = first.match(ANSWER_LABEL);
      if (ans) {
        const lines = [ans[3]];
        // a new labelled line (> ANSWER 2:, > TIP:) starts a new box
        while (i + 1 < body.length && /^\s*>/.test(body[i + 1].text) && !startsBox(body[i + 1].text, true)) {
          i += 1;
          lines.push(body[i].text.trim().replace(/^>\s?/, ""));
        }
        const md = lines.join("\n").trim();
        const word = /solution/i.test(ans[1]) ? "solution" : "answer";
        if (md) blocks.push({ id: bid(), type: "reveal", label: ans[2] ? `Show ${word} to ${ans[2]}` : `Show ${word}`, md });
        continue;
      }
      const lab = first.match(/^(NOTE|TIP|WARNING|CAUTION|REMEMBER|EXAMPLE|IMPORTANT|DID YOU KNOW\??)\s*[:\-–]\s*(.*)$/i);
      const tone: "note" | "tip" | "warning" = !lab ? "note" : /tip/i.test(lab[1]) ? "tip" : /warning|caution|important/i.test(lab[1]) ? "warning" : "note";
      const prefix = lab && /example|remember|did you know/i.test(lab[1]) ? `**${lab[1].replace(/\?$/, "").replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w/g, (c) => c.toLowerCase())}:** ` : "";
      const out = [prefix + (lab ? lab[2] : first)];
      while (i + 1 < body.length && /^\s*>/.test(body[i + 1].text) && !startsBox(body[i + 1].text, false)) {
        i += 1;
        out.push(body[i].text.trim().replace(/^>\s?/, ""));
      }
      const md = out.join("\n").trim();
      if (md) blocks.push({ id: bid(), type: "callout", tone, md });
      continue;
    }
    text.push(raw);
  }
  flushText();
  if (!blocks.length) issues.push({ line: s.line, level: "warning", message: `Lesson "${title}" has no content. It will be imported empty.` });
  return { title, blocks, questions: [], line: s.line, checks };
}

/** "> ANSWER 3: …", "> Solution: …", "> Sagot sa 2: …" — a hidden answer box. Groups: 1 word, 2 number, 3 text. */
const ANSWER_LABEL = /^(ANSWER|ANSWERS|SOLUTION|SOLUTIONS|SAGOT)(?:\s+(?:TO\s+|SA\s+)?(?:NO\.?\s*|#\s*)?(\d+[a-z]?))?\s*[:\-–]\s*(.*)$/i;
const CALLOUT_LABEL = /^(NOTE|TIP|WARNING|CAUTION|REMEMBER|EXAMPLE|IMPORTANT|DID YOU KNOW\??)\s*[:\-–]/i;

/** Does this "> …" line open a new box? An answer always does; another callout label also ends an answer box. */
function startsBox(raw: string, alsoCallouts: boolean): boolean {
  const inner = unwrap(raw.trim().replace(/^>\s?/, ""));
  return ANSWER_LABEL.test(inner) || (alsoCallouts && CALLOUT_LABEL.test(inner));
}

function parseQuestion(s: Section, issues: Issue[]): ParsedQuestion | null {
  const typeText = s.title.toLowerCase();
  let kind: QuestionKind | null = /multiple|choice|\bmc\b|mcq/.test(typeText) ? "mc" : /numer|number|comput|calcul|problem|solv/.test(typeText) ? "numeric" : null;

  const promptLines: string[] = [];
  const choices: { text: string; correct: boolean; line: number }[] = [];
  const explain: string[] = [];
  let answerRaw: { text: string; line: number } | null = null;
  let unit: string | undefined;
  let tol: { v: number; type: "pct" | "abs" } | null = null;
  let points = 1;
  let seconds: number | null = null;
  let mode: "prompt" | "choices" | "explain" = "prompt";

  for (const { text: raw, line } of s.body) {
    const t = unwrap(raw);
    if (!t) {
      if (mode === "explain") explain.push("");
      else if (mode === "prompt" && promptLines.length) promptLines.push("");
      continue;
    }
    let m = t.match(/^(ANSWER|CORRECT ANSWER|CORRECT|KEY|ANSWER KEY)\s*[:\-–]\s*(.+)$/i);
    if (m) { answerRaw = { text: m[2].trim(), line }; mode = "choices"; continue; }
    m = t.match(/^(EXPLAIN|EXPLANATION|SOLUTION|WHY|RATIONALE)\s*[:\-–]\s*(.*)$/i);
    if (m) { mode = "explain"; if (m[2].trim()) explain.push(m[2].trim()); continue; }
    m = t.match(/^(UNITS?)\s*[:\-–]\s*(.+)$/i);
    if (m) { unit = m[2].trim(); continue; }
    m = t.match(/^(TOLERANCE|TOL|ALLOWANCE)\s*[:\-–]\s*±?\s*([\d.]+)\s*(%)?/i);
    if (m) { tol = { v: parseFloat(m[2]), type: m[3] ? "pct" : "abs" }; continue; }
    m = t.match(/^POINTS?\s*[:\-–]\s*([\d.]+)/i);
    if (m) { points = parseFloat(m[1]); continue; }
    m = t.match(/^(TIME|SECONDS|TIME LIMIT)\s*[:\-–]\s*(\d+)/i);
    if (m) { seconds = parseInt(m[2], 10); continue; }
    m = t.match(/^\(?([A-Fa-f])[).:]\s+(.+)$/);
    if (m && mode !== "explain") {
      let txt = m[2].trim();
      let correct = false;
      const marks = [/\s*\*\s*$/, /\s*\((correct|answer|tama)\)\s*$/i, /\s*\[(correct|answer)\]\s*$/i, /\s*[✓✔✅]\s*$/, /^\*\s*/];
      for (const r of marks) if (r.test(txt)) { correct = true; txt = txt.replace(r, "").trim(); }
      txt = unwrap(txt);
      choices.push({ text: txt, correct, line });
      mode = "choices";
      continue;
    }
    if (mode === "explain") explain.push(t);
    else if (mode === "prompt") promptLines.push(raw.trim());
    else issues.push({ line, level: "warning", message: `Line ignored (not a choice, ANSWER, EXPLAIN, UNIT, TOLERANCE, POINTS or TIME): "${t.slice(0, 60)}"` });
  }

  const prompt = promptLines.join("\n").trim();
  const explanation = explain.join("\n").trim() || null;
  if (!kind) kind = choices.length ? "mc" : answerRaw && parseNumber(answerRaw.text) ? "numeric" : null;
  const where = prompt ? `"${prompt.slice(0, 50)}${prompt.length > 50 ? "…" : ""}"` : "this question";
  let bad = false;
  const err = (line: number, message: string) => { issues.push({ line, level: "error", message }); bad = true; };

  if (!kind) err(s.line, `Can't tell what kind of question ${where} is. Use  === QUESTION: multiple choice ===  or  === QUESTION: numeric ===.`);
  if (!prompt) err(s.line, "Question has no question text.");
  if (prompt.length > LIMITS.prompt) err(s.line, `Question text is over ${LIMITS.prompt} characters.`);
  if (explanation && explanation.length > LIMITS.explanation) err(s.line, `Explanation is over ${LIMITS.explanation} characters.`);
  if (!(points > 0 && points <= 100)) { issues.push({ line: s.line, level: "warning", message: `POINTS must be between 1 and 100; used 1 for ${where}.` }); points = 1; }
  if (seconds !== null && !(seconds >= 10 && seconds <= 1800)) { issues.push({ line: s.line, level: "warning", message: `TIME must be 10–1800 seconds; the quiz's default time will be used for ${where}.` }); seconds = null; }

  const correct: ParsedQuestion["correct"] = {};
  if (kind === "mc") {
    if (choices.length < LIMITS.choicesMin || choices.length > LIMITS.choicesMax) err(s.line, `${where} has ${choices.length} choice(s); multiple choice needs ${LIMITS.choicesMin} to ${LIMITS.choicesMax}, written as A) … B) …`);
    for (const c of choices) if (!c.text || c.text.length > LIMITS.choice) err(c.line, `Choice is empty or over ${LIMITS.choice} characters.`);
    let idx = choices.findIndex((c) => c.correct);
    const marked = choices.filter((c) => c.correct).length;
    if (answerRaw) {
      const letter = answerRaw.text.match(/^\(?([A-Fa-f])\b/);
      if (letter) {
        const li = letter[1].toUpperCase().charCodeAt(0) - 65;
        if (li >= choices.length) err(answerRaw.line, `ANSWER says ${letter[1].toUpperCase()} but there are only ${choices.length} choices.`);
        else if (marked && li !== idx) err(answerRaw.line, `ANSWER says ${letter[1].toUpperCase()} but a different choice is marked with *. Keep only one.`);
        else idx = li;
      } else if (!marked) err(answerRaw.line, `ANSWER should be the letter of the right choice (e.g. ANSWER: B).`);
    }
    if (marked > 1) err(s.line, `${where} has ${marked} choices marked correct. Multiple choice needs exactly one.`);
    else if (idx < 0 && !bad) err(s.line, `${where} has no right answer. Put * after the right choice (e.g. "B) 32.5 *") or add "ANSWER: B".`);
    if (idx >= 0) correct.index = idx;
  } else if (kind === "numeric") {
    if (!answerRaw) err(s.line, `${where} has no ANSWER. Add a line like  ANSWER: 32.5`);
    else {
      const p = parseNumber(answerRaw.text);
      if (!p) err(answerRaw.line, `ANSWER "${answerRaw.text}" isn't a plain number. Write it as a decimal, e.g. ANSWER: 0.333 (not 1/3).`);
      else {
        correct.value = p.value;
        if (!unit && p.rest) unit = p.rest.replace(/^[,;]\s*/, "");
      }
    }
    if (choices.length) issues.push({ line: s.line, level: "warning", message: `${where} is numeric, so its A) B) lines were ignored.` });
    if (tol === null) {
      correct.tol = 1;
      correct.tol_type = "pct";
    } else {
      correct.tol = tol.v;
      correct.tol_type = tol.type;
    }
    if (unit) correct.unit = unit.slice(0, 30);
  }
  if (bad || !kind) return null;
  return { kind, prompt, choices: kind === "mc" ? choices.map((c) => c.text) : [], correct, explanation, points, seconds, line: s.line };
}

// ---------------------------------------------------------------------------------------------------------------
// Prompt builder: what the teacher copies into their AI chat.

export type CourseLevel = "college" | "jhs" | "shs";

export interface PromptOptions {
  subject: string;
  level: CourseLevel;
  gradeLevel?: string; // e.g. "Grade 8"
  topic: string;
  language: "English" | "Filipino" | "Taglish";
  lessons: number; // how many lessons to split the material into
  questionsPerLesson: number;
  numericShare: "none" | "some" | "mostly";
}

const LEVEL_TEXT: Record<CourseLevel, string> = {
  college: "college/university students",
  jhs: "Junior High School students in the Philippines (DepEd K to 12)",
  shs: "Senior High School students in the Philippines (DepEd K to 12)",
};

export function buildPrompt(o: PromptOptions): string {
  const who = `${o.gradeLevel ? o.gradeLevel + " " : ""}${LEVEL_TEXT[o.level]}`;
  const numeric =
    o.numericShare === "none" ? "Use multiple choice questions only." :
    o.numericShare === "mostly" ? "Most questions should be numeric (the student computes a number); the rest multiple choice." :
    "Include some numeric questions (the student computes a number) where the topic has calculations; the rest multiple choice.";
  return `You are helping a teacher turn their own teaching material into lessons for an online class app called Hasa.

SUBJECT: ${o.subject}
STUDENTS: ${who}
TOPIC: ${o.topic}
LANGUAGE: Write in ${o.language}${o.language === "Taglish" ? " (natural classroom Taglish: Filipino sentences with English technical terms)" : ""}.
SIZE: ${o.lessons} lesson${o.lessons === 1 ? "" : "s"}, each followed by ${o.questionsPerLesson} quiz question${o.questionsPerLesson === 1 ? "" : "s"}.

HOW TO WRITE IT
1. Use ONLY the material I attach or paste after this prompt. Do not add facts that are not in it.
   If something needed is missing or unclear in the material, write a line [CHECK: what the teacher should verify].
2. Explain step by step, at the level of these students, with short paragraphs.
3. Every worked example must show each step of the computation with the numbers, so the teacher can check it.
   Double-check every number and every answer key before you finish.
4. ${numeric}
5. Each question must be answerable from its own lesson. Exactly one choice is correct. Wrong choices should be believable mistakes.
6. Where a picture or diagram would help, write a line [IMAGE: what the picture should show]. Do not draw it.

OUTPUT FORMAT (follow exactly; output nothing else, no greeting, no code block)
=== LESSON: <lesson title> ===
## <section heading>
<paragraphs; math inline as $...$, e.g. $A = \\frac{1}{2}bh$>
$$<a formula on its own line, in LaTeX>$$
> TIP: <a short tip>
> NOTE: <a short note>
> WARNING: <a common mistake>
> ANSWER 1: <the answer to practice exercise 1, with the working; hidden until the student taps it>
[IMAGE: <what the picture shows>]
[CHECK: <something the teacher must verify>]

=== QUESTION: multiple choice ===
<question text>
A) <choice>
B) <choice> *
C) <choice>
D) <choice>
EXPLAIN: <why the answer is right, with the working>

=== QUESTION: numeric ===
<question text with all the numbers needed>
ANSWER: <the number only, as a decimal>
UNIT: <unit, if any>
TOLERANCE: <how close counts as correct, e.g. 1%>
EXPLAIN: <the solution, step by step>

RULES FOR THE FORMAT
- Start each lesson with "=== LESSON: title ===" and each question with "=== QUESTION: multiple choice ===" or "=== QUESTION: numeric ===".
- Put each lesson's questions right after that lesson.
- Mark the one correct choice with a * at the end of its line.
- Numeric ANSWER is a plain decimal number (write 0.333, not 1/3).
- If a lesson ends with practice exercises ("Test Yourself"), never print their answers as plain text: put each one in its own "> ANSWER 1:" box (students tap to see it).
- Do not use tables, HTML, or code blocks.

Here is my material:
`;
}

/** The DB question row shape (minus ids) for an import. */
export function toQuestionRow(q: ParsedQuestion, courseId: string, lessonId: string) {
  return {
    course_id: courseId,
    lesson_id: lessonId,
    kind: q.kind,
    prompt: q.prompt,
    choices: q.choices,
    correct: q.correct,
    explanation: q.explanation,
    points: q.points,
    seconds: q.seconds,
    active: false,
  };
}
