"""ME 322L Week 1 lesson content (Measurement of Irregular Plane Areas) as Hasa lesson blocks.

Written fresh for Hasa from the TUP Visayas ME 322L learning module (compiled by Engr. Arnel P. Villanueva, 2020).
The module is marked "not for reproduction", so the explanations, examples and figures here are original;
only the standard formulas and instrument facts come from it. Every number below is checked by
scripts/me322l_week1_figures.py and the checks at the bottom of this file.

Run: python3 scripts/me322l_week1_content.py  -> writes supabase/seed/me322l_week1.sql
"""
import json, pathlib, itertools

ROOT = pathlib.Path(__file__).resolve().parent.parent
_ids = itertools.count(1)


def _id():
    return f"w1b{next(_ids):03d}"


def h(text, level=2):
    return {"id": _id(), "type": "heading", "text": text, "level": level}


def t(md):
    return {"id": _id(), "type": "text", "md": md.strip()}


def eq(latex):
    return {"id": _id(), "type": "equation", "latex": latex.strip()}


def img(url, alt, caption=""):
    return {"id": _id(), "type": "image", "url": url, "alt": alt, "caption": caption}


def co(tone, md):
    return {"id": _id(), "type": "callout", "tone": tone, "md": md.strip()}


def rv(label, md):
    """Hidden answer: folded until the student taps it."""
    return {"id": _id(), "type": "reveal", "label": label, "md": md.strip()}


def hr():
    return {"id": _id(), "type": "divider"}


FIG = "/lessons/me322l"

LESSONS = []

# ---------------------------------------------------------------- 1. Orientation
LESSONS.append(("Course orientation", [
    t("""
Welcome to **ME 322L – Mechanical Engineering Laboratory 1**. This is a laboratory course: each week you take one kind of
measurement, learn the instrument behind it, collect data, and judge how good that data is. Engineers rarely get a
measurement that is exactly right, so a big part of this course is learning **how wrong a measurement might be, and why**.
"""),
    h("What you will be able to do"),
    t("""
By the end of the course you should be able to:

- choose a suitable method or instrument for a measurement and explain how it works;
- take readings carefully and record them in a proper data table;
- compute results, percent error and averages from your own data;
- compare methods and explain where the differences come from;
- calibrate common instruments against a standard (thermometers in Week 2, pressure gauges in Week 3).
"""),
    h("How this course works in Hasa"),
    t("""
- Lessons are grouped **by week**. Open the week, read the lessons in order, and finish with **Test Yourself**.
- Formulas are written out in full, and every worked example uses numbers you can check with your own calculator. Do check them.
- Your instructor publishes each week when it starts. If a week looks empty, it simply hasn't been opened yet.
"""),
    h("Laboratory conduct"),
    t("""
A laboratory is a shared workplace with real equipment. The basics:

1. **Come prepared.** Read the week's lessons before the lab session.
2. **Handle instruments with care.** Planimeters, thermometers and gauges are precision tools; a dropped planimeter loses its calibration.
3. **Follow instructions the first time**, and ask when something is unclear.
4. **Record data as you take it**, in ink or directly in your data sheet, never from memory afterwards.
5. **Keep your workspace tidy** and return equipment where you found it.
6. **Respect your groupmates**: share the work, listen, and contribute to the discussion.
7. **Follow the dress code** and any safety instructions for hot baths, pressurised equipment or electrical apparatus.
"""),
    h("Grading"),
    t("""
| Component | Weight |
|---|---|
| Weekly assessment: attendance, quizzes, reports, recitation, board work and seatwork | 70% |
| Term examination (midterm or end-term exam) | 30% |

- **Midterm grade** = 0.70 × (weekly assessment, Weeks 1–6) + 0.30 × (midterm exam)
- **End-term grade** = 0.70 × (weekly assessment, Weeks 8–13) + 0.30 × (end-term exam)
- **Final grade** = (midterm grade + end-term grade) ÷ 2
"""),
    co("note", "Your instructor will confirm the grading details for this term. If anything here differs from what is announced in class, the announcement wins."),
    h("This week"),
    t("""
**Week 1: Measurement of Irregular Plane Areas.** You will measure the same irregular figure three ways (by counting
squares, by the measuring-ordinate rules and with a polar planimeter), then compare the results.
"""),
]))

# ---------------------------------------------------------------- 2. Why irregular areas
LESSONS.append(("Irregular areas: what they are and why we measure them", [
    t("""
A **regular** figure (rectangle, triangle, circle, trapezoid) has a formula for its area. An **irregular** figure is bounded
by a curve that has no simple formula, so we have to **measure** its area instead of computing it.
"""),
    h("Where irregular areas show up in mechanical engineering"),
    t("""
- **Indicator diagrams** of engines and compressors. The area enclosed by the pressure–volume loop, times the diagram's
  scales, is the **work done per cycle**, which leads to indicated power.
- **Flow-meter and steam-flow charts.** The area under a rate-versus-time record gives the **total quantity** that flowed
  (for example, the steam delivered to a turbine over a shift).
- **Velocity profiles** in pipes and ducts. Integrating velocity across the section gives the **flow rate**.
- **Plans and maps**: lot areas, cross-sections of cuts and fills, the area of a casting pattern.

In each case the area *stands for* a physical quantity, which is why measuring it accurately matters.
"""),
    co("tip", "Whenever you measure an area on a chart, ask what one square centimetre of paper represents (joules, kilograms, cubic metres). The area alone is only half the answer; the chart's scales give the other half."),
    h("Three ways to measure an irregular area"),
    t("""
| Method | Idea | Tools |
|---|---|---|
| **Graphical (grid)** | Cover the figure with equal squares and count them | Grid paper or a ruled grid, pencil |
| **Measuring-ordinate** | Slice the figure into strips of equal width and apply a rule (trapezoidal, Durand's or Simpson's) | Ruler, pencil |
| **Polar planimeter** | Trace the outline; the instrument integrates the area mechanically | Planimeter |

The next three lessons cover one method each.
"""),
    h("Units you will use"),
    t("""
- 1 in = 2.54 cm, so **1 in² = 6.4516 cm²**.
- 1 cm² = 100 mm²; 1 m² = 10 000 cm².
- When a figure is drawn **to scale** 1 : *S*, a length on paper is multiplied by *S*, so an **area is multiplied by *S*²**.
"""),
    h("Percent error"),
    t("""
To compare a method against a reference value (in this lab, usually the average planimeter reading or a known test area):
"""),
    eq(r"\%\ \text{error} = \frac{A_\text{method} - A_\text{reference}}{A_\text{reference}} \times 100\%"),
    t("""
A **negative** percent error means the method read **low**; a positive one means it read **high**. Keep the sign: it tells
you about the method's habits.
"""),
]))

# ---------------------------------------------------------------- 3. Graphical method
LESSONS.append(("Method 1: the graphical (grid) method", [
    t("""
The simplest idea: cover the figure with a grid of equal squares and **count** how many fit inside. Each square has a
known area, so the count gives the area.
"""),
    h("Procedure"),
    t("""
1. Draw (or trace) the figure onto grid paper, or rule a grid over it with equal spacing, for example **1 cm** or **1 mm**.
2. Count the **complete squares** that lie fully inside the outline.
3. Look at the **incomplete squares** cut by the outline. Pair them up so that two (or more) partial squares together make
   roughly one whole square, and count each pair as one.
4. Estimate any partial squares left over as a fraction of a square.
5. Add everything up and multiply by the area of one square.
"""),
    eq(r"A = \left(N_\text{complete} + N_\text{matched} + \text{estimated leftover}\right) \times A_\text{square}"),
    h("Worked example"),
    img(f"{FIG}/w1-grid-method.svg", "Irregular figure on a 1 cm grid with 26 complete squares shaded teal and 13 incomplete squares shaded orange",
        "Figure 1. The Week 1 practice figure on a 1 cm grid."),
    t("""
In Figure 1 each square is 1 cm × 1 cm = **1 cm²**.

- Complete squares (teal): **26**
- Incomplete squares (orange): **13**. Matching them in pairs gives **6** whole squares, with **1** square left over that
  is only about **0.3** filled.

So the area is:
"""),
    eq(r"A = (26 + 6 + 0.3)\times 1\ \text{cm}^2 = 32.3\ \text{cm}^2"),
    t("""
The true area of this figure, found by integrating its curve, is **32.37 cm²**, so the grid estimate is off by about
−0.2%. You will meet this same figure in the next two lessons.
"""),
    h("Where the errors come from"),
    t("""
- **Judging partial squares.** Matching pieces by eye is subjective, and two people rarely get the same count.
- **Grid size.** A coarse grid has many partial squares along the outline. A finer grid (1 mm instead of 1 cm) shrinks that
  border zone and improves accuracy, at the cost of far more counting.
- **Drawing errors.** Tracing the outline onto the grid adds its own error.
"""),
    co("tip", "Count in an organised way, row by row, and tick off squares as you go. Most counting mistakes are squares counted twice or skipped."),
    co("warning", "Don't count every touched square as a full square. That always overestimates the area. Always pair up the partial squares."),
]))

# ---------------------------------------------------------------- 4. Measuring-ordinate rules
LESSONS.append(("Method 2: measuring-ordinate rules (trapezoidal, Durand's, Simpson's)", [
    t("""
Instead of squares, slice the figure into **strips of equal width** with parallel lines (usually vertical). Measure the
height of the figure along each line. These heights are the **ordinates**. Then combine them with a rule.
"""),
    img(f"{FIG}/w1-ordinates.svg", "The practice figure divided into 8 strips of width 1 centimetre by 9 vertical ordinates labelled Y0 to Y8",
        "Figure 2. The same figure sliced into n = 8 strips of width W = 1.0 cm."),
    h("Setting up"),
    t("""
1. Draw parallel lines across the figure at a **common spacing** $W$, starting and ending at the extreme edges.
2. Count the **strips**, $n$. There is always **one more ordinate than strips** (8 strips → 9 ordinates, $Y_0$ to $Y_8$).
3. Measure each ordinate $Y_0, Y_1, \\dots, Y_n$ with a ruler.

For Figure 2: $W = 1.0$ cm, $n = 8$, and the ordinates (cm) are 2.0, 3.6, 4.5, 5.0, 5.2, 4.9, 4.2, 3.0, 1.4.
"""),
    co("warning", "Simpson's rule needs an **even** number of strips. Decide on your strip count *before* you draw the lines, so you don't end up with an odd number."),
    h("Trapezoidal rule"),
    t("Treat each strip as a trapezoid (straight top). Adding the trapezoids gives:"),
    eq(r"A = W\left(\tfrac{1}{2}Y_0 + Y_1 + Y_2 + \cdots + Y_{n-1} + \tfrac{1}{2}Y_n\right)"),
    t("""
The two end ordinates count half; every inner ordinate counts once. Because the straight tops cut across curves, the
trapezoidal rule **underestimates** areas whose outline bulges outward (like ours) and overestimates ones that cave in.
"""),
    eq(r"A = 1.0\left(\tfrac{1}{2}(2.0) + 3.6 + 4.5 + 5.0 + 5.2 + 4.9 + 4.2 + 3.0 + \tfrac{1}{2}(1.4)\right) = 1.0(1.0 + 30.4 + 0.7) = 32.10\ \text{cm}^2"),
    h("Durand's rule"),
    t("A refinement that weights the ordinates near the ends differently, to make up for the curvature the trapezoids miss:"),
    eq(r"A = W\left(0.4Y_0 + 1.1Y_1 + Y_2 + Y_3 + \cdots + Y_{n-2} + 1.1Y_{n-1} + 0.4Y_n\right)"),
    eq(r"A = 1.0\left(0.4(2.0) + 1.1(3.6) + (4.5 + 5.0 + 5.2 + 4.9 + 4.2) + 1.1(3.0) + 0.4(1.4)\right)"),
    eq(r"A = 1.0(0.80 + 3.96 + 23.80 + 3.30 + 0.56) = 32.42\ \text{cm}^2"),
    t("Durand's rule works with any number of strips, but it is meant for at least 4."),
    h("Simpson's rule"),
    t("""
Fit a **parabola** through each group of three ordinates (two strips at a time). Parabolas follow curves much better
than straight lines, which gives the alternating 4–2–4 weights:
"""),
    eq(r"A = \frac{W}{3}\left(Y_0 + 4Y_1 + 2Y_2 + 4Y_3 + \cdots + 2Y_{n-2} + 4Y_{n-1} + Y_n\right)"),
    t("Odd-numbered ordinates get 4, even-numbered inner ordinates get 2, and the two ends get 1. This is why $n$ must be even."),
    eq(r"A = \frac{1.0}{3}\Big(2.0 + 4(3.6 + 5.0 + 4.9 + 3.0) + 2(4.5 + 5.2 + 4.2) + 1.4\Big)"),
    eq(r"A = \frac{1.0}{3}(2.0 + 66.0 + 27.8 + 1.4) = \frac{97.2}{3} = 32.40\ \text{cm}^2"),
    h("Comparing the rules"),
    t("""
| Rule | Area (cm²) | Error vs true area 32.37 cm² |
|---|---|---|
| Trapezoidal | 32.10 | −0.8% |
| Durand's | 32.42 | +0.2% |
| Simpson's | 32.40 | +0.1% |

For smooth curves, **Simpson's rule is usually the most accurate**, Durand's is close behind, and the trapezoidal rule
is the simplest but the least accurate. All three improve as the strips get narrower.
"""),
    co("tip", "If you are stuck with an odd number of strips, apply Simpson's rule to an even number of them and the trapezoidal rule to the one strip left over, then add the two parts."),
    h("Common mistakes"),
    t("""
- Using the **number of ordinates** as $n$. $n$ is the number of **strips**.
- Forgetting the ½ (trapezoidal), the 0.4 and 1.1 (Durand's), or the ÷3 (Simpson's).
- Applying Simpson's rule with an odd $n$. The formula then silently gives a wrong answer.
- Skipping an end ordinate because it is zero. A zero ordinate is still an ordinate and still counts in $n$.
"""),
]))

# ---------------------------------------------------------------- 5. Polar planimeter
LESSONS.append(("Method 3: the polar planimeter", [
    t("""
A **planimeter** measures area by tracing the outline. You guide a pointer once around the figure and a rolling wheel
does the integration for you. The most common type is the **polar planimeter**, invented by Jakob Amsler in 1854.
"""),
    img(f"{FIG}/w1-planimeter.svg", "Schematic top view of a polar planimeter: pole weight and needle, pole arm, pivot joint, tracer arm, measuring wheel with vernier, counting dial and tracer point",
        "Figure 3. Main parts of a polar planimeter (schematic)."),
    h("Parts"),
    t("""
- **Pole weight and needle**: the fixed centre the whole instrument swings around. The weight keeps the needle from moving.
- **Pole arm**: connects the pole to the pivot joint. Its length does **not** affect the reading.
- **Tracer arm**: carries the **tracer point** (or a lens with a dot) that you guide along the outline.
- **Measuring wheel (roller)**: rests on the paper and rolls as the tracer arm moves. Its rim is divided into 100 parts, read against a fixed **vernier**.
- **Counting dial**: geared to the wheel. It counts whole turns of the wheel.
"""),
    h("How it works"),
    t("""
The measuring wheel's axis is parallel to the tracer arm, so the wheel **only rolls when the arm moves sideways**
(perpendicular to itself). Motion along the arm just makes the wheel slide. When you trace a closed outline with the pole
**outside** the figure, all the back-and-forth sliding cancels out, and the net amount the wheel has rolled, $s$, is
proportional to the enclosed area:
"""),
    eq(r"A = L \times s"),
    t("""
where $L$ is the length of the tracer arm (pivot to tracer point). The instrument's scales are simply marked so that they
read $L \\times s$ directly in area units.

If the figure is too big and the pole has to go **inside** it, the arm sweeps a full circle and an extra area is
added: the instrument's **constant** (the area of its "zero circle", engraved on older Amsler models). Then the area
is the constant plus the reading. The LASICO L10 used in our lab is **not** calibrated for pole-inside use. Instead,
split a large figure into smaller parts and measure each one with the pole outside.
"""),
    h("Reading the instrument"),
    t("""
A mechanical planimeter gives a **4-digit reading** from three scales:

1. **Counting dial**: the **first** digit. If its pointer is between two numbers, take the lower one.
2. **Measuring wheel**: the **second and third** digits. Read the numbered mark just before the vernier's zero (second
   digit), then the small division just before it (third digit). If the vernier zero is between 9 and 0, the second digit is 9.
3. **Vernier**: the **fourth** digit. Find the vernier line that lines up best with any line on the wheel; its number is the last digit.

**Example.** The dial pointer is between 3 and 4 → **3**. The vernier zero is past the 2 on the wheel → **2**, and just
past the 7th small division → **7**. Vernier line 4 lines up best → **4**. The reading is $N = 3274$.

If you didn't zero the instrument first, take a reading at the start point and another at the end, and subtract:
$N = N_\\text{final} - N_\\text{initial}$.
"""),
    co("note", "The counter only goes up to 9999. When measuring a large area, watch the dial and add 10 000 for each complete turn it makes."),
    h("From reading to area (LASICO L10)"),
    t("For a figure drawn full size (1 : 1), multiply the reading by the instrument's **unit value** $u$:"),
    eq(r"A = u \times N, \qquad u = 0.01\ \text{in}^2 = 0.0645\ \text{cm}^2"),
    t("So $N = 3274$ means $A = 3274 \\times 0.0645 = 211.2$ cm² (or 32.74 in²)."),
    t("For a drawing at scale 1 : *Sc*, the paper area is multiplied by the square of the scale:"),
    eq(r"A_\text{actual} = Sc^2 \times u \times N"),
    t("""
**Example.** On a 1 : 100 plan, $N = 1240$ gives a paper area of $1240 \\times 0.0645 = 79.98$ cm², so the actual area is
$100^2 \\times 79.98 = 799\\,800$ cm² = **79.98 m²**. For results in acres, divide square feet by 43 560.
"""),
    h("Measuring procedure"),
    t("""
1. Use a flat table and a suitable surface: not glossy, torn or taped. Cover a poor surface with tracing paper.
2. Put the tracer point near the centre of the figure and place the pole weight so the pole arm and tracer arm make about a **90°** angle.
3. Trace quickly around the outline once without reading, to check that the wheel stays on the paper and the whole outline can be reached in one sweep.
4. Choose a starting point **S** on the outline. Zero the counter, or record the initial reading.
5. Trace the outline **clockwise**, keeping the tracer point exactly on the line, until you are back at S.
6. Take the reading and compute the area.
7. Repeat for **three trials** and use the average.
"""),
    co("warning", "Keep the instrument flat on the paper. If the measuring wheel lifts off, even briefly, that part of the trace isn't counted."),
    h("Checking the calibration"),
    t("""
Trace a known test square, for example **10 cm × 10 cm = 100 cm²**. It should read $N = 100 / 0.0645 \\approx 1550$.

- Reading **too low** → **shorten** the tracer arm.
- Reading **too high** → **lengthen** it.

(Since $A = L \\times s$, a shorter arm makes the wheel roll farther for the same area, which raises the reading.) Loosen
the arm lock screws underneath, adjust, re-measure, and lock again once the test square reads correctly.
"""),
    co("tip", "Watch a planimeter in action before the lab: https://www.youtube.com/watch?v=jMvEOmpy8Kw"),
]))

# ---------------------------------------------------------------- 6. Lab activity + Test Yourself
LESSONS.append(("Lab activity and Test Yourself", [
    h("Lab activity: one figure, three methods"),
    t("""
**Materials:** the irregular figure handed out in class (or the Week 1 practice figure), ruler, pencil, grid or tracing
paper, polar planimeter.

1. **Graphical method.** Rule a 1 cm grid (or use 1 mm grid paper), count the complete squares, match the incomplete
   ones, estimate the leftovers and compute the area.
2. **Measuring-ordinate method.** Choose an even number of strips, draw the ordinates, measure them and the common width,
   and compute the area with the trapezoidal, Durand's and Simpson's rules.
3. **Polar planimeter.** Check the calibration with the test square, then take three trials on the figure and average them.
4. **Compare.** Use the planimeter average as the reference and compute each method's percent error.
"""),
    h("Sample results (practice figure)"),
    t("""
Planimeter trials: $N$ = 501, 503 and 502, giving 32.31, 32.44 and 32.38 cm² (average **32.38 cm²**).

| Method | Area (cm²) | % error vs planimeter |
|---|---|---|
| Graphical (1 cm grid) | 32.3 | −0.2% |
| Trapezoidal rule | 32.10 | −0.9% |
| Durand's rule | 32.42 | +0.1% |
| Simpson's rule | 32.40 | +0.1% |
| Planimeter, trial 1 | 32.31 | — |
| Planimeter, trial 2 | 32.44 | — |
| Planimeter, trial 3 | 32.38 | — |
| **Planimeter, average** | **32.38** | reference |

Your own numbers will differ. What matters is that your table is complete, your arithmetic is right, and you can explain the differences.
"""),
    h("For your report"),
    t("""
- Discuss and compare the accuracy of the graphical method and the measuring-ordinate methods.
- Explain the operating principle of the polar planimeter in your own words.
- State the main sources of error in your own measurements and how you could reduce them.
"""),
    hr(),
    h("Test Yourself"),
    t("Try these before looking at the answers below."),
    t("""
**1.** A figure is divided into 6 strips of width 0.5 cm. Its ordinates (cm) are 0, 2.4, 3.1, 3.3, 2.8, 1.6 and 0. Find
its area by (a) the trapezoidal rule, (b) Durand's rule and (c) Simpson's rule.

**2.** A classmate drew 7 strips and wants to use Simpson's rule. What is wrong, and how can it be fixed without redrawing everything?

**3.** A LASICO L10 planimeter on a full-size figure reads $N = 0778$. What is the area in cm² and in in²?

**4.** You forgot to zero the counter. The reading was 1215 at the start point and 1689 after tracing. What is the area in cm²?

**5.** The 10 cm × 10 cm test square reads 1520. Is the instrument reading high or low, and how do you adjust it?

**6.** On an engine indicator diagram, what physical quantity does the enclosed area represent?

**7.** Why does a 1 mm grid usually give a more accurate area than a 1 cm grid?
"""),
    hr(),
    h("Answers", 3),
    rv("Show answer to 1", """
**1.** (a) Trapezoidal: $0.5(0 + 2.4 + 3.1 + 3.3 + 2.8 + 1.6 + 0) = 0.5(13.2) = 6.60$ cm².
(b) Durand's: $0.5(0 + 1.1(2.4) + 3.1 + 3.3 + 2.8 + 1.1(1.6) + 0) = 0.5(13.6) = 6.80$ cm².
(c) Simpson's: $\\tfrac{0.5}{3}(0 + 4(2.4 + 3.3 + 1.6) + 2(3.1 + 2.8) + 0) = \\tfrac{0.5}{3}(41.0) = 6.83$ cm².
"""),
    rv("Show answer to 2", """
**2.** Simpson's rule needs an even number of strips. Apply it to 6 of the strips and use the trapezoidal rule on the
remaining strip, then add the two areas. (Or add one more ordinate so there are 8 strips.)
"""),
    rv("Show answer to 3", "**3.** $A = 778 \\times 0.0645 = 50.18$ cm², or $778 \\times 0.01 = 7.78$ in²."),
    rv("Show answer to 4", "**4.** $N = 1689 - 1215 = 474$, so $A = 474 \\times 0.0645 = 30.57$ cm²."),
    rv("Show answer to 5", "**5.** It should read about 1550, so 1520 is **low**. Shorten the tracer arm slightly, re-check the test square, and repeat until it reads correctly."),
    rv("Show answer to 6", "**6.** The **work done per cycle** (after applying the diagram's pressure and volume scales). From that you get the indicated power."),
    rv("Show answer to 7", "**7.** Only the squares cut by the outline need guessing. A finer grid makes that border zone much thinner compared with the whole area, so the guessing error shrinks."),
    hr(),
    h("References", 3),
    t("""
- TUP Visayas, *ME 322L Mechanical Engineering Laboratory 1 – Learning Module*, compiled by Engr. A. P. Villanueva (2020).
- C. F. Shoop and G. L. Tuve, *Mechanical Engineering Practice*, 5th ed.
- C. W. Messersmith, C. F. Warner and R. A. Olsen, *Mechanical Engineering Laboratory*, 2nd ed.
"""),
]))

COURSE = {
    "code": "ME 322L",
    "title": "Mechanical Engineering Laboratory 1",
    "school": "TUP Visayas",
    "description": "Hands-on measurement in the ME laboratory: areas, temperature, pressure and the instruments behind them.",
}
WEEKS = [
    (1, "Measurement of irregular plane areas", "Graphical method, measuring-ordinate rules and the polar planimeter."),
    (2, "Measurement of temperature", "Calibrating liquid-in-glass thermometers with a comparison bath."),
    (3, "Measurement of pressure", "Calibrating Bourdon gauges with a dead-weight gauge tester."),
]


def checks():
    Y = [2.0, 3.6, 4.5, 5.0, 5.2, 4.9, 4.2, 3.0, 1.4]
    trap = Y[0] / 2 + sum(Y[1:-1]) + Y[-1] / 2
    dur = 0.4 * Y[0] + 1.1 * Y[1] + sum(Y[2:-2]) + 1.1 * Y[-2] + 0.4 * Y[-1]
    simp = (Y[0] + Y[-1] + 4 * sum(Y[1:-1:2]) + 2 * sum(Y[2:-1:2])) / 3
    assert (round(trap, 2), round(dur, 2), round(simp, 2)) == (32.10, 32.42, 32.40)
    Yt, Wt = [0, 2.4, 3.1, 3.3, 2.8, 1.6, 0], 0.5
    assert round(Wt * (sum(Yt[1:-1])), 2) == 6.60
    assert round(Wt * (1.1 * Yt[1] + sum(Yt[2:-2]) + 1.1 * Yt[-2]), 2) == 6.80
    assert round(Wt / 3 * (4 * sum(Yt[1:-1:2]) + 2 * sum(Yt[2:-1:2])), 2) == 6.83
    assert round(778 * 0.0645, 2) == 50.18 and round(474 * 0.0645, 2) == 30.57
    assert round(3274 * 0.0645, 1) == 211.2 and round(1240 * 0.0645, 2) == 79.98
    pl = [round(n * 0.0645, 2) for n in (501, 503, 502)]
    assert pl == [32.31, 32.44, 32.38] and round(sum(n * 0.0645 for n in (501, 503, 502)) / 3, 2) == 32.38
    assert round(100 / 0.0645) == 1550


def sql():
    checks()
    payload = {"course": COURSE, "weeks": [{"number": n, "title": ti, "summary": su} for n, ti, su in WEEKS],
               "week1_lessons": [{"title": title, "blocks": blocks} for title, blocks in LESSONS]}
    data = json.dumps(payload, ensure_ascii=False)
    assert "$seed$" not in data
    return f"""-- Seed: ME 322L course, Weeks 1-3 and the Week 1 lessons (generated by scripts/me322l_week1_content.py; do not edit by hand).
-- Runs AS the course owner through RLS (set owner_email). Additive and safe to re-run:
--   * creates the course if the owner has none with code 'ME 322L', otherwise uses the existing one;
--   * fills only EMPTY course description / week titles / week summaries (never overwrites what the teacher typed);
--   * adds missing weeks as hidden; adds Week 1 lessons whose titles aren't there yet, as drafts, after existing lessons.
-- Undo (lessons only): delete from public.hasa_lessons where course_id = '<course id>' and blocks->0->>'id' like 'w1b%';
do $do$
declare
  owner_email text := 'sotoearl@gmail.com';
  v_owner uuid;
  v_course uuid;
  v_week uuid;
  d jsonb := $seed${data}$seed$::jsonb;
  w jsonb;
  l jsonb;
  pos int;
  added int := 0;
begin
  select id into v_owner from public.hasa_profiles where lower(email) = owner_email and platform_role in ('teacher', 'admin');
  if v_owner is null then raise exception 'owner % not found or not a teacher', owner_email; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select id into v_course from public.hasa_courses where owner_id = v_owner and code = d->'course'->>'code' order by created_at limit 1;
  if v_course is null then
    insert into public.hasa_courses (code, title, school, description)
    values (d->'course'->>'code', d->'course'->>'title', d->'course'->>'school', d->'course'->>'description')
    returning id into v_course;
  else
    update public.hasa_courses set description = d->'course'->>'description'
     where id = v_course and coalesce(description, '') = '';
  end if;
  for w in select * from jsonb_array_elements(d->'weeks') loop
    select id into v_week from public.hasa_weeks where course_id = v_course and number = (w->>'number')::int;
    if v_week is null then
      insert into public.hasa_weeks (course_id, number, title, summary, published)
      values (v_course, (w->>'number')::int, w->>'title', w->>'summary', false)
      returning id into v_week;
    else
      update public.hasa_weeks set title = case when coalesce(title, '') = '' then w->>'title' else title end,
                                   summary = case when coalesce(summary, '') = '' then w->>'summary' else summary end
       where id = v_week;
    end if;
    if (w->>'number')::int = 1 then
      select coalesce(max(position) + 1, 0) into pos from public.hasa_lessons where week_id = v_week;
      for l in select * from jsonb_array_elements(d->'week1_lessons') loop
        if not exists (select 1 from public.hasa_lessons where week_id = v_week and title = l->>'title') then
          insert into public.hasa_lessons (week_id, course_id, position, title, blocks, published)
          values (v_week, v_course, pos, l->>'title', l->'blocks', false);
          pos := pos + 1;
          added := added + 1;
        end if;
      end loop;
    end if;
  end loop;
  execute 'reset role';
  raise notice 'course %: % Week 1 lessons added', v_course, added;
end $do$;
"""


if __name__ == "__main__":
    out = ROOT / "supabase/seed/me322l_week1.sql"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(sql())
    n_blocks = sum(len(b) for _, b in LESSONS)
    print(f"wrote {out.relative_to(ROOT)}: {len(LESSONS)} lessons, {n_blocks} blocks, {out.stat().st_size} bytes")
