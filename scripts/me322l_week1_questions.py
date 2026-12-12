"""Draft question bank for ME 322L Week 1 (irregular plane areas), saved INACTIVE so the teacher reviews before use.
Also swaps the orientation lesson's fixed grading text (block w1b009) for the live "grading" block.

Run: python3 scripts/me322l_week1_questions.py  -> writes supabase/seed/me322l_week1_questions.sql
Every numeric answer is computed here, not typed.
"""
import json, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
L_WHY = "Irregular areas: what they are and why we measure them"
L_GRID = "Method 1: the graphical (grid) method"
L_ORD = "Method 2: measuring-ordinate rules (trapezoidal, Durand's, Simpson's)"
L_PLAN = "Method 3: the polar planimeter"
U = 0.0645  # LASICO L10 unit value, cm² per count

Q = []


def mc(lesson, prompt, choices, correct, explanation, seconds=None):
    assert 2 <= len(choices) <= 6 and 0 <= correct < len(choices)
    Q.append(dict(lesson=lesson, kind="mc", prompt=prompt, choices=choices, correct={"index": correct}, explanation=explanation, seconds=seconds))


def num(lesson, prompt, value, tol, tol_type, unit, explanation, seconds=150):
    Q.append(dict(lesson=lesson, kind="numeric", prompt=prompt, choices=[], correct={"value": round(value, 4), "tol": tol, "tol_type": tol_type, "unit": unit},
                  explanation=explanation, seconds=seconds))


# --- why / units / percent error
mc(L_WHY, "On an engine indicator diagram, the enclosed area (together with the diagram's scales) represents:",
   ["The work done per cycle", "The maximum cylinder pressure", "The average piston speed", "The heat lost to the cooling water"], 0,
   "The area of a pressure–volume loop is ∮p dV, the work per cycle; it leads to indicated power.")
mc(L_WHY, "A method gives a percent error of **−1.5%** against the reference. This means the method:",
   ["Read 1.5% lower than the reference", "Read 1.5% higher than the reference", "Was off by 1.5 cm²", "Is invalid and must be repeated"], 0,
   "A negative percent error means the method's value is below the reference value.")
mc(L_WHY, "$1\\ \\text{in}^2$ is equal to:", ["6.4516 cm²", "2.54 cm²", "25.4 cm²", "0.155 cm²"], 0, "1 in = 2.54 cm, so 1 in² = 2.54² = 6.4516 cm².")
v = 12.0 * 50 ** 2 / 1e4
num(L_WHY, "A plan is drawn to a scale of **1 : 50**. A lot measures **12.0 cm²** on the paper. What is its actual area in **m²**?", v, 1, "pct", "m²",
    "Areas scale with the square of the scale: 12.0 × 50² = 30 000 cm² = 3.0 m².")

# --- grid method
mc(L_GRID, "When using the graphical (grid) method, what should you do with the incomplete squares cut by the outline?",
   ["Match them up so partial squares together make whole squares", "Count every touched square as a full square", "Ignore them completely", "Count each one as exactly half a square"], 0,
   "Pairing partial squares estimates their combined area; counting every touched square always overestimates.")
v = (41 + 7 + 0.5) * 1.0
num(L_GRID, "On a **1 cm** grid you count **41** complete squares, match the incomplete squares into **7** whole squares, and estimate the leftover as **0.5** square. What is the area in cm²?",
    v, 0.05, "abs", "cm²", "(41 + 7 + 0.5) × 1 cm² = 48.5 cm².", seconds=120)
v = 130 * 0.5 ** 2
num(L_GRID, "You use a **5 mm** grid and get a total of **130** squares (complete plus matched). What is the area in cm²?", v, 0.05, "abs", "cm²",
    "One 5 mm square is 0.5 cm × 0.5 cm = 0.25 cm², so 130 × 0.25 = 32.5 cm².", seconds=120)
mc(L_GRID, "Why does a 1 mm grid usually give a more accurate area than a 1 cm grid?",
   ["The zone of guessed partial squares along the outline becomes much smaller compared with the whole area", "Millimetres are a more accurate unit than centimetres",
    "Smaller squares are easier to count", "Finer grid paper is printed more precisely"], 0,
   "Only squares cut by the outline need estimating; a finer grid makes that border zone thin compared with the total.")

# --- measuring-ordinate rules
Y, W = [0, 3, 4, 3, 0], 2.0
trap = W * (Y[0] / 2 + sum(Y[1:-1]) + Y[-1] / 2)
simp = W / 3 * (Y[0] + Y[-1] + 4 * sum(Y[1:-1:2]) + 2 * sum(Y[2:-1:2]))
dur = W * (0.4 * Y[0] + 1.1 * Y[1] + sum(Y[2:-2]) + 1.1 * Y[-2] + 0.4 * Y[-1])
assert (trap, round(simp, 4), round(dur, 4)) == (20.0, 21.3333, 21.2)
base = "A figure is divided into **4 strips** of width **W = 2.0 cm**. Its ordinates are **0, 3, 4, 3 and 0 cm**. "
num(L_ORD, base + "Find its area by the **trapezoidal rule** (cm²).", trap, 0.05, "abs", "cm²", "A = 2.0(½·0 + 3 + 4 + 3 + ½·0) = 20.0 cm².")
num(L_ORD, base + "Find its area by **Simpson's rule** (cm²).", simp, 0.02, "abs", "cm²", "A = (2.0/3)(0 + 4·3 + 2·4 + 4·3 + 0) = (2/3)(32) = 21.33 cm².")
num(L_ORD, base + "Find its area by **Durand's rule** (cm²).", dur, 0.05, "abs", "cm²", "A = 2.0(0.4·0 + 1.1·3 + 4 + 1.1·3 + 0.4·0) = 2.0(10.6) = 21.2 cm².")
mc(L_ORD, "Simpson's rule can only be applied directly when the figure has:", ["An even number of strips", "An odd number of strips", "At least 10 ordinates", "Equal ordinates"], 0,
   "Simpson's rule fits a parabola through each pair of strips, so the strips must come in pairs.")
mc(L_ORD, "A figure is measured with **9 ordinates**. How many strips, $n$, does it have?", ["8", "9", "10", "4.5"], 0, "There is always one more ordinate than strips.")
mc(L_ORD, "For an outline that bulges outward (convex), the trapezoidal rule tends to:", ["Underestimate the area", "Overestimate the area", "Give the exact area", "Depend on the units used"], 0,
   "Straight chords cut inside an outward-bulging curve, leaving out a sliver of area each strip.")
mc(L_ORD, "In Simpson's rule, the weights of the ordinates from $Y_0$ to $Y_n$ follow the pattern:",
   ["1, 4, 2, 4, 2, …, 4, 1", "1, 2, 4, 2, 4, …, 2, 1", "½, 1, 1, …, 1, ½", "0.4, 1.1, 1, …, 1.1, 0.4"], 0,
   "Ends 1, odd-numbered ordinates 4, even-numbered inner ordinates 2. (½,1,…,½ is trapezoidal; 0.4, 1.1 is Durand's.)")

# --- planimeter
v = 620 * U
num(L_PLAN, "A LASICO L10 planimeter traces a full-size (1 : 1) figure and reads **N = 0620**. What is the area in cm²?", v, 0.05, "abs", "cm²", "A = u × N = 0.0645 × 620 = 39.99 cm².")
v = (2786 - 2240) * U
num(L_PLAN, "You forgot to zero the counter. It read **2240** at the start point and **2786** after tracing a full-size figure. What is the area in cm²? (LASICO L10)", v, 0.03, "abs", "cm²",
    "N = 2786 − 2240 = 546, so A = 546 × 0.0645 = 35.22 cm².")
v = 200 ** 2 * U * 450 / 1e4
num(L_PLAN, "On a plan drawn at **1 : 200**, a LASICO L10 reads **N = 0450**. What is the actual area in **m²**?", v, 0.5, "pct", "m²",
    "Paper area = 450 × 0.0645 = 29.03 cm²; actual = 200² × 29.03 = 1 161 000 cm² = 116.1 m².")
mc(L_PLAN, "The 10 cm × 10 cm test square reads **too high**. What adjustment fixes it?", ["Lengthen the tracer arm", "Shorten the tracer arm", "Move the pole weight closer", "Trace counter-clockwise"], 0,
   "Since A = L × s, a longer tracer arm makes the wheel roll less for the same area, lowering the reading.")
mc(L_PLAN, "How does the length of the pole arm affect a polar planimeter's reading?", ["It does not affect the reading", "It must equal the tracer arm length", "It sets the unit value u", "A longer pole arm doubles the reading"], 0,
   "Only the tracer arm length enters A = L × s; the pole arm length just changes the reach.")
mc(L_PLAN, "The measuring wheel registers motion only when the tracer arm moves:", ["Sideways, perpendicular to itself", "Along its own length", "Around the pole in a full circle", "Clockwise"], 0,
   "The wheel's axis is parallel to the tracer arm, so it rolls only for sideways motion and slides for motion along the arm.")
mc(L_PLAN, "In a 4-digit planimeter reading, the **fourth (last)** digit is read from the:", ["Vernier", "Counting dial", "Numbered marks on the measuring wheel", "Small divisions on the measuring wheel"], 0,
   "Dial → first digit; wheel numbered mark → second; wheel small division → third; vernier → fourth.")

assert len(Q) == 22


def sql():
    data = json.dumps(Q, ensure_ascii=False)
    assert "$q$" not in data
    return f"""-- Seed: draft ME 322L Week 1 questions (INACTIVE, for review) + live grading block in the orientation lesson.
-- Generated by scripts/me322l_week1_questions.py; do not edit by hand. Runs as the course owner through RLS.
-- Safe to re-run: skips questions whose prompt already exists in the course; the grading swap only touches block w1b009.
-- Undo: delete from public.hasa_questions where course_id = '<course id>' and created_at >= '<run time>';
do $do$
declare
  owner_email text := 'sotoearl@gmail.com';
  v_owner uuid; v_course uuid; v_lesson uuid; q jsonb; added int := 0; missing text := '';
  d jsonb := $q${data}$q$::jsonb;
begin
  select id into v_owner from public.hasa_profiles where lower(email) = owner_email and platform_role in ('teacher', 'admin');
  select id into v_course from public.hasa_courses where owner_id = v_owner and code = 'ME 322L' order by created_at limit 1;
  if v_course is null then raise exception 'ME 322L not found for %', owner_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  for q in select * from jsonb_array_elements(d) loop
    select id into v_lesson from public.hasa_lessons where course_id = v_course and title = q->>'lesson' limit 1;
    if v_lesson is null then missing := missing || ' [' || (q->>'lesson') || ']'; continue; end if;
    if exists (select 1 from public.hasa_questions where course_id = v_course and prompt = q->>'prompt') then continue; end if;
    insert into public.hasa_questions (course_id, lesson_id, kind, prompt, choices, correct, explanation, seconds, active)
    values (v_course, v_lesson, q->>'kind', q->>'prompt', q->'choices', q->'correct', q->>'explanation', nullif(q->>'seconds', '')::int, false);
    added := added + 1;
  end loop;
  -- orientation lesson: replace the fixed grading text with the live grading block
  update public.hasa_lessons
     set blocks = (select jsonb_agg(case when b->>'id' = 'w1b009' then jsonb_build_object('id', 'w1b009', 'type', 'grading') else b end order by n)
                     from jsonb_array_elements(blocks) with ordinality t(b, n))
   where course_id = v_course and title = 'Course orientation' and blocks @> '[{{"id":"w1b009","type":"text"}}]';
  execute 'reset role';
  raise notice 'added % draft questions; missing lessons:%', added, coalesce(nullif(missing, ''), ' none');
end $do$;
"""


if __name__ == "__main__":
    out = ROOT / "supabase/seed/me322l_week1_questions.sql"
    out.write_text(sql())
    by = {}
    for q in Q:
        by[q["lesson"]] = by.get(q["lesson"], 0) + 1
    print(f"wrote {out.relative_to(ROOT)}: {len(Q)} questions", {k[:22]: v for k, v in by.items()})
