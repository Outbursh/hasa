// Run: node scripts/test-lesson-format.ts   (Node 22+, type stripping)
// Prints one line: TESTS: N passed, M failed
import { parseLessonText, buildPrompt } from "../lib/lessonFormat.ts";

let pass = 0, fail = 0;
const failed: string[] = [];
function check(name: string, cond: boolean, info?: unknown) {
  if (cond) pass++;
  else { fail++; failed.push(name + (info !== undefined ? " → " + JSON.stringify(info).slice(0, 300) : "")); }
}

// 1. Clean answer in the exact format
const clean = `=== LESSON: Measuring Irregular Areas ===
## Why we measure irregular areas
Engineers often need the area of shapes with curved edges, like a lot boundary or a leaf.

The simplest method uses a grid.
$$A = W \\sum y$$
> TIP: Count partial squares in pairs.
> Two halves make one.
[IMAGE: a leaf traced on 1 cm grid paper]
---
### Practice
- Trace the shape
- Count the squares

=== QUESTION: multiple choice ===
Simpson's rule needs an even number of:
A) strips *
B) ordinates
C) squares
D) points
EXPLAIN: It fits a parabola over each pair of strips.

=== QUESTION: numeric ===
A 5 mm grid gives 130 squares. What is the area?
ANSWER: 32.5
UNIT: cm²
TOLERANCE: 0.05
EXPLAIN: Each square is 0.25 cm², so 130 × 0.25 = 32.5 cm².
POINTS: 2
TIME: 120
`;
let r = parseLessonText(clean);
check("clean ok", r.ok, r.issues);
check("clean 1 lesson", r.lessons.length === 1);
const L = r.lessons[0];
check("title", L.title === "Measuring Irregular Areas", L.title);
const types = L.blocks.map((b) => b.type).join(",");
check("block order", types === "heading,text,equation,callout,image,divider,heading,text", types);
check("equation latex", (L.blocks[2] as { latex: string }).latex === "A = W \\sum y", L.blocks[2]);
check("callout tip joined", L.blocks[3].type === "callout" && (L.blocks[3] as { tone: string; md: string }).tone === "tip" && (L.blocks[3] as { md: string }).md === "Count partial squares in pairs.\nTwo halves make one.", L.blocks[3]);
check("image placeholder", L.blocks[4].type === "image" && (L.blocks[4] as { url: string; alt: string }).url === "" && (L.blocks[4] as { alt: string }).alt.includes("leaf"));
check("text paragraphs merged", (L.blocks[1] as { md: string }).md.includes("\n\nThe simplest method"), L.blocks[1]);
check("h3", (L.blocks[6] as { level: number }).level === 3);
check("2 questions", L.questions.length === 2);
check("mc correct A", L.questions[0].kind === "mc" && L.questions[0].correct.index === 0 && L.questions[0].choices[0] === "strips", L.questions[0]);
check("mc explanation", L.questions[0].explanation === "It fits a parabola over each pair of strips.");
const nq = L.questions[1];
check("numeric", nq.kind === "numeric" && nq.correct.value === 32.5 && nq.correct.unit === "cm²" && nq.correct.tol === 0.05 && nq.correct.tol_type === "abs", nq);
check("points/time", nq.points === 2 && nq.seconds === 120, nq);

// 2. Typical chat quirks: greeting, code fence, bold headers, numbered lesson, ANSWER letter, (correct) marker, % tolerance, answer with unit
const quirky = `Sure! Here's your lesson in the Hasa format:

\`\`\`
**=== LESSON 1: Ang Photosynthesis ===**
## Ano ang photosynthesis?
Ang mga halaman ay gumagawa ng pagkain gamit ang **sikat ng araw**.
\\[
6CO_2 + 6H_2O \\rightarrow C_6H_{12}O_6 + 6O_2
\\]
> **Remember:** Chlorophyll is green.
[CHECK: Confirm the module uses "glucose" not "asukal".]

**=== QUESTION 1 (Multiple Choice) ===**
Saan nangyayari ang photosynthesis?
a) Mitochondria
b) Chloroplast (correct)
c) Nucleus
**Explanation:** Sa chloroplast may chlorophyll.

=== Question: Numeric ===
Ilang molecule ng oxygen ang nagagawa?
Answer: 6 molecules
Tolerance: 0%
\`\`\`
Let me know if you want more questions!`;
r = parseLessonText(quirky);
check("quirky ok", r.ok, r.issues);
check("quirky preamble warning", r.issues.some((i) => i.message.startsWith("Skipped")), r.issues);
check("quirky title", r.lessons[0]?.title === "Ang Photosynthesis", r.lessons[0]?.title);
check("quirky \\[ \\] equation", r.lessons[0]?.blocks.some((b) => b.type === "equation" && (b as { latex: string }).latex.includes("C_6H_{12}O_6")));
check("remember callout labelled", r.lessons[0]?.blocks.some((b) => b.type === "callout" && (b as { md: string }).md.startsWith("**Remember:**")), r.lessons[0]?.blocks);
check("check box + count", r.lessons[0]?.checks === 1 && r.issues.some((i) => i.message.includes("check")));
const q1 = r.lessons[0]?.questions[0];
check("lowercase choices + (correct)", q1?.correct.index === 1 && q1?.choices[1] === "Chloroplast", q1);
check("bold Explanation", q1?.explanation === "Sa chloroplast may chlorophyll.", q1);
const q2 = r.lessons[0]?.questions[1];
check("answer with unit word", q2?.correct.value === 6 && q2?.correct.unit === "molecules" && q2?.correct.tol === 0 && q2?.correct.tol_type === "pct", q2);
check("trailing chatter not a question line issue", !r.issues.some((i) => i.level === "error"));

// 3. ANSWER: letter instead of *, and default tolerance
r = parseLessonText(`=== LESSON: X ===
Text.
=== QUESTION: multiple choice ===
Pick:
A) one
B) two
C) three
ANSWER: C
=== QUESTION: numeric ===
Compute 1,250 + 0.5
ANSWER: 1,250.5
`);
check("answer letter", r.ok && r.lessons[0].questions[0].correct.index === 2, r);
check("thousands separator + default 1%", r.lessons[0]?.questions[1]?.correct.value === 1250.5 && r.lessons[0].questions[1].correct.tol === 1 && r.lessons[0].questions[1].correct.tol_type === "pct", r.lessons[0]?.questions[1]);

// 4. Errors that must be caught
r = parseLessonText(`=== QUESTION: multiple choice ===
Orphan?
A) a *
B) b
=== LESSON: Y ===
Body
=== QUESTION: multiple choice ===
No answer here
A) x
B) y
=== QUESTION: multiple choice ===
Two answers
A) x *
B) y *
=== QUESTION: multiple choice ===
Only one choice
A) x *
=== QUESTION: numeric ===
Fraction answer
ANSWER: 1/3
=== QUESTION: numeric ===
Missing answer
=== QUESTION: multiple choice ===
Conflict
A) x *
B) y
ANSWER: B
=== QUESTION ===
What kind?
`);
check("errors not ok", !r.ok);
const msgs = r.issues.filter((i) => i.level === "error").map((i) => i.message);
check("orphan question", msgs.some((m) => m.includes("before any === LESSON")), msgs);
check("no right answer", msgs.some((m) => m.includes("has no right answer")), msgs);
check("two answers", msgs.some((m) => m.includes("2 choices marked correct")), msgs);
check("too few choices", msgs.some((m) => m.includes("has 1 choice")), msgs);
check("fraction", msgs.some((m) => m.includes("isn't a plain number")), msgs);
check("missing numeric answer", msgs.some((m) => m.includes("has no ANSWER")), msgs);
check("answer conflict", msgs.some((m) => m.includes("different choice is marked")), msgs);
check("unknown kind", msgs.some((m) => m.includes("Can't tell what kind")), msgs);
check("error lines are real", r.issues.every((i) => i.line >= 0), r.issues);
check("bad questions not imported", r.lessons[0]?.questions.length === 0, r.lessons[0]?.questions);

// 5. Nothing in the format
r = parseLessonText("Photosynthesis is how plants make food.\nIt uses sunlight.");
check("no lessons error", !r.ok && r.lessons.length === 0 && r.issues[0].message.startsWith("No lessons found"), r.issues);

// 6. Scientific notation, unclosed $$, empty lesson, out-of-range points/time
r = parseLessonText(`=== LESSON: Z ===
$$E = mc^2
more
=== LESSON: Empty ===
=== QUESTION: numeric ===
Charge?
ANSWER: 1.6 × 10^-19
UNIT: C
POINTS: 500
TIME: 5
`);
check("unclosed $$ warning", r.issues.some((i) => i.message.includes("never closed")), r.issues);
check("empty lesson warning", r.issues.some((i) => i.message.includes("has no content")));
const sq = r.lessons[1]?.questions[0];
check("sci notation", sq && Math.abs((sq.correct.value ?? 0) - 1.6e-19) < 1e-30, sq);
check("points/time reset", sq?.points === 1 && sq?.seconds === null, sq);
check("still ok (warnings only)", r.ok, r.issues);

// 7. Prompt builder includes the format and the options
const p = buildPrompt({ subject: "Science 8", level: "jhs", gradeLevel: "Grade 8", topic: "Photosynthesis", language: "Taglish", lessons: 2, questionsPerLesson: 5, numericShare: "some" });
check("prompt has format", p.includes("=== LESSON:") && p.includes("=== QUESTION: numeric ===") && p.includes("[CHECK:"));
check("prompt has options", p.includes("Grade 8 Junior High School") && p.includes("Taglish") && p.includes("2 lessons, each followed by 5 quiz questions"));
// The prompt's own example must parse (placeholders aside) — guards against format drift between prompt and parser
const exampleStart = p.indexOf("=== LESSON:");
const exampleEnd = p.indexOf("RULES FOR THE FORMAT");
const example = p.slice(exampleStart, exampleEnd).replace(/<question text>/, "What is it?").replace(/<question text with all the numbers needed>/, "Compute 2+2").replace(/<the number only, as a decimal>/, "4");
r = parseLessonText(example);
check("prompt example parses", r.ok && r.lessons[0].questions.length === 2 && r.lessons[0].questions[0].correct.index === 1, r.issues);

check("prompt asks for hidden answers", p.includes("> ANSWER 1:"));
check("prompt example has a hidden answer", r.lessons[0]?.blocks.some((b) => b.type === "reveal"), r.lessons[0]?.blocks);

// 8. Hidden answers: > ANSWER n: / > SOLUTION: / > SAGOT: become fold-out reveal blocks; continuation lines join
const hidden = `=== LESSON: Test Yourself ===
**1.** Find the area.
> ANSWER 1: $A = 0.5(13.2) = 6.60$ cm².
> Check with Simpson's rule too.
> SOLUTION: Work it out step by step.
> Sagot sa 2: Mababa.
> TIP: answers fold away
`;
r = parseLessonText(hidden);
const hb = r.lessons[0]?.blocks ?? [];
check("hidden ok", r.ok, r.issues);
check("hidden block types", hb.map((b) => b.type).join(",") === "text,reveal,reveal,reveal,callout", hb.map((b) => b.type));
const rv = hb.filter((b) => b.type === "reveal") as { label: string; md: string }[];
check("hidden numbered label", rv[0]?.label === "Show answer to 1", rv[0]);
check("hidden continuation joined", rv[0]?.md === "$A = 0.5(13.2) = 6.60$ cm².\nCheck with Simpson's rule too.", rv[0]);
check("hidden solution label", rv[1]?.label === "Show solution" && rv[1]?.md === "Work it out step by step.", rv[1]);
check("hidden Filipino label", rv[2]?.label === "Show answer to 2" && rv[2]?.md === "Mababa.", rv[2]);

console.log(`TESTS: ${pass} passed, ${fail} failed${failed.length ? "\n - " + failed.join("\n - ") : ""}`);
process.exit(fail ? 1 : 0);
