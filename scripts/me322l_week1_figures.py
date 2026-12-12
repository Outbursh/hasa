"""Generates the Week 1 (irregular plane areas) SVG figures and prints the numbers the lesson text uses.
Run: python3 scripts/me322l_week1_figures.py  (writes public/lessons/me322l/*.svg)"""
import math, json, pathlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "public/lessons/me322l"
Y = [2.0, 3.6, 4.5, 5.0, 5.2, 4.9, 4.2, 3.0, 1.4]   # ordinates, cm, every 1 cm
W = 1.0

def catmull(points, steps=40):
    """Smooth curve through the ordinate tops (centripetal-free uniform Catmull-Rom)."""
    pts = [points[0]] + points + [points[-1]]
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        for s in range(steps):
            t = s / steps
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2
                                    + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3) for k in (0, 1)))
    out.append(points[-1])
    return out

curve = catmull([(i * W, y) for i, y in enumerate(Y)])

def f(x):
    for (x0, y0), (x1, y1) in zip(curve, curve[1:]):
        if x0 <= x <= x1:
            return y0 if x1 == x0 else y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return 0.0

# "true" area of the smooth figure (fine numerical integration)
N = 80000
true_area = sum(f((i + 0.5) * 8 / N) for i in range(N)) * 8 / N

# grid squares (1 cm): full if the curve stays above the square's top over its whole width
full, partial = [], []
for gx in range(8):
    lo = min(f(gx + k / 200) for k in range(201))
    hi = max(f(gx + k / 200) for k in range(201))
    for gy in range(6):
        if gy + 1 <= lo:
            full.append((gx, gy))
        elif gy < hi:
            partial.append((gx, gy))

S, X0, Y0 = 50, 60, 330   # px per cm, origin
px = lambda x: X0 + x * S
py = lambda y: Y0 - y * S
path = "M" + " L".join(f"{px(x):.1f},{py(y):.1f}" for x, y in curve)
area_path = f"M{px(0)},{py(0)} L" + " L".join(f"{px(x):.1f},{py(y):.1f}" for x, y in curve) + f" L{px(8)},{py(0)} Z"
style = """<style>text{font-family:'Atkinson Hyperlegible',Arial,sans-serif;fill:#1f1c17}.s{font-size:13px}.m{font-size:15px}.b{font-weight:700}</style>"""

def svg(w, h, body, title):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-label="{title}"><title>{title}</title><rect width="100%" height="100%" fill="#fffdf8"/>{style}{body}</svg>'

# Figure 1: grid method
b = []
for gx, gy in full:
    b.append(f'<rect x="{px(gx)}" y="{py(gy+1)}" width="{S}" height="{S}" fill="#cfe8e4"/>')
for gx, gy in partial:
    b.append(f'<rect x="{px(gx)}" y="{py(gy+1)}" width="{S}" height="{S}" fill="#f7dcc9"/>')
for i in range(9):
    b.append(f'<line x1="{px(i)}" y1="{py(0)}" x2="{px(i)}" y2="{py(6)}" stroke="#c9bfae" stroke-width="1"/>')
for j in range(7):
    b.append(f'<line x1="{px(0)}" y1="{py(j)}" x2="{px(8)}" y2="{py(j)}" stroke="#c9bfae" stroke-width="1"/>')
b.append(f'<path d="{area_path}" fill="none" stroke="#1f1c17" stroke-width="2.5"/>')
b.append(f'<text x="{px(8)+12}" y="{py(5.6)}" class="s b">1 square = 1 cm²</text>')
b.append(f'<rect x="{px(8)+12}" y="{py(4.9)}" width="16" height="16" fill="#cfe8e4"/><text x="{px(8)+34}" y="{py(4.9)+13}" class="s">complete: {len(full)}</text>')
b.append(f'<rect x="{px(8)+12}" y="{py(4.3)}" width="16" height="16" fill="#f7dcc9"/><text x="{px(8)+34}" y="{py(4.3)+13}" class="s">incomplete: {len(partial)}</text>')
(OUT / "w1-grid-method.svg").write_text(svg(640, 360, "".join(b), "Irregular figure on a 1 cm grid, complete squares in teal and incomplete squares in orange"))

# Figure 2: measuring-ordinate method
b = [f'<path d="{area_path}" fill="#e2f0ee" stroke="none"/>']
for i, y in enumerate(Y):
    b.append(f'<line x1="{px(i)}" y1="{py(0)}" x2="{px(i)}" y2="{py(y)}" stroke="#1d7069" stroke-width="2"/>')
    b.append(f'<text x="{px(i)}" y="{py(y)-8}" text-anchor="middle" class="s">{y}</text>')
    b.append(f'<text x="{px(i)}" y="{py(0)+20}" text-anchor="middle" class="s b">Y<tspan dy="4" font-size="10">{i}</tspan></text>')
b.append(f'<path d="{path}" fill="none" stroke="#1f1c17" stroke-width="2.5"/>')
b.append(f'<line x1="{px(0)}" y1="{py(0)}" x2="{px(8)}" y2="{py(0)}" stroke="#1f1c17" stroke-width="2.5"/>')
b.append(f'<line x1="{px(2)}" y1="{py(0)+34}" x2="{px(3)}" y2="{py(0)+34}" stroke="#d2602a" stroke-width="2" marker-start="url(#a)" marker-end="url(#a)"/>')
b.append(f'<text x="{px(2.5)}" y="{py(0)+52}" text-anchor="middle" class="s b" fill="#9c4012">W = 1.0 cm</text>')
b.append(f'<text x="{px(8)+12}" y="{py(5.4)}" class="s b">n = 8 strips</text><text x="{px(8)+12}" y="{py(5.0)}" class="s">9 ordinates (cm)</text>')
defs = '<defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#d2602a"/></marker></defs>'
(OUT / "w1-ordinates.svg").write_text(svg(640, 400, defs + "".join(b), "Irregular figure divided into 8 strips of width 1 cm by 9 vertical ordinates"))

# Figure 3: polar planimeter parts (schematic, top view)
pole = (110, 300); joint = (330, 120); tracer = (560, 250)
b = []
b.append('<rect x="20" y="20" width="600" height="340" fill="none"/>')
b.append(f'<path d="M470,215 C520,170 610,190 600,250 C592,305 520,320 480,290 C450,268 445,238 470,215 Z" fill="#e2f0ee" stroke="#1f1c17" stroke-width="2" stroke-dasharray="6 4"/>')
b.append(f'<line x1="{pole[0]}" y1="{pole[1]}" x2="{joint[0]}" y2="{joint[1]}" stroke="#1f1c17" stroke-width="7" stroke-linecap="round"/>')
b.append(f'<line x1="{joint[0]}" y1="{joint[1]}" x2="{tracer[0]}" y2="{tracer[1]}" stroke="#1d7069" stroke-width="7" stroke-linecap="round"/>')
b.append(f'<circle cx="{pole[0]}" cy="{pole[1]}" r="22" fill="#6b6457"/><circle cx="{pole[0]}" cy="{pole[1]}" r="4" fill="#fff"/>')
b.append(f'<circle cx="{joint[0]}" cy="{joint[1]}" r="9" fill="#fffdf8" stroke="#1f1c17" stroke-width="3"/>')
b.append(f'<circle cx="{tracer[0]}" cy="{tracer[1]}" r="6" fill="#d2602a"/>')
wx, wy = 395, 156
b.append(f'<rect x="{wx-26}" y="{wy-12}" width="52" height="24" rx="5" fill="#d2602a" transform="rotate(30 {wx} {wy})"/>')
b.append(f'<circle cx="{wx+20}" cy="{wy-34}" r="15" fill="#fffdf8" stroke="#1f1c17" stroke-width="2"/>')
labels = [
    (pole[0]-10, pole[1]+48, "Pole weight + needle (fixed centre)"),
    (150, 190, "Pole arm"),
    (joint[0]-20, joint[1]-22, "Pivot joint"),
    (438, 112, "Counting dial (first digit)"),
    (250, 228, "Measuring wheel + vernier"),
    (400, 350, "Figure, traced clockwise"),
    (520, 215, ""),
]
for x, y, t in labels:
    if t:
        b.append(f'<text x="{x}" y="{y}" class="s">{t}</text>')
b.append(f'<text x="{tracer[0]-62}" y="{tracer[1]+30}" class="s b" fill="#9c4012">Tracer point</text>')
b.append(f'<text x="452" y="168" class="s">Tracer arm</text>')
b.append(f'<line x1="330" y1="214" x2="384" y2="170" stroke="#6b6457" stroke-width="1.2"/>')
b.append('<text x="30" y="40" class="m b">Polar planimeter — top view (schematic)</text>')
(OUT / "w1-planimeter.svg").write_text(svg(640, 380, "".join(b), "Schematic of a polar planimeter showing pole weight, pole arm, pivot, tracer arm, measuring wheel, counting dial and tracer point"))

print(json.dumps({"true_area": round(true_area, 2), "full": len(full), "partial": len(partial)}))
