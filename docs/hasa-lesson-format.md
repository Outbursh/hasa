# Hasa Lesson Format (v1)

Plain text that any AI chat (ChatGPT, Gemini, Claude) can write and Hasa can import. Teachers normally never type this
themselves: Hasa's **Make a lesson with AI** button builds a prompt that tells the AI to answer in this format.
Parser: `lib/lessonFormat.ts`. Tests: `node scripts/test-lesson-format.ts`.

## Lessons
```
=== LESSON: Measuring Irregular Areas ===
## Section heading            (### for a smaller heading)
Paragraphs in Markdown. Inline math: $A = \frac{1}{2}bh$
$$A = W \sum y$$              (an equation on its own line; \[ … \] also works)
> TIP: a short tip            (also NOTE:, WARNING:, REMEMBER:, EXAMPLE:; more > lines continue the box)
> ANSWER 1: the working     a hidden answer: folded until the student taps "Show answer to 1"
                              (also ANSWER:, SOLUTION:, SAGOT:; more > lines continue it)
[IMAGE: what the picture shows]   becomes an empty picture block; the teacher uploads the picture
[CHECK: what to verify]           becomes a yellow "Teacher check" box; remove it before publishing
---                           (a divider line)
```

## Questions (each goes right after its lesson)
```
=== QUESTION: multiple choice ===
Question text
A) choice
B) the right choice *         (or "(correct)", or a separate line "ANSWER: B")
C) choice
EXPLAIN: why, with the working
POINTS: 2                     (optional, default 1)
TIME: 90                      (optional, seconds 10–1800; default = the quiz's time per item)

=== QUESTION: numeric ===
Question text with all the numbers
ANSWER: 32.5                  (a decimal number; a unit after it is fine: "32.5 cm²")
UNIT: cm²                     (optional)
TOLERANCE: 1%                 (optional; "0.05" = within 0.05; default 1%)
EXPLAIN: the solution
```

## What Hasa does with it
- Lessons are added to the chosen week as **unpublished drafts**; questions go to the Question bank **switched off**.
- Problems are listed with their line number before anything is imported. Errors (e.g. no right answer, "1/3" as a numeric
  answer, a question before any lesson) must be fixed; warnings (e.g. the AI's greeting was skipped) are just information.
- Tolerated: code fences around the answer, **bold** markers, "LESSON 1:", lowercase "a)", "Answer:" / "Explanation:" labels.
