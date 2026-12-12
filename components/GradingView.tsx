"use client";

import { DEFAULT_GRADING, finalFormula, gradingFormulas, round } from "@/lib/grading";
import type { Grading } from "@/lib/types";

/** The course's grading scheme as students see it (also used by the "Grading table" lesson block). */
export default function GradingView({ grading }: { grading?: Grading | null }) {
  const g = grading?.terms?.length ? grading : DEFAULT_GRADING;
  return (
    <div className="grading-view">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Term</th>
              <th>Part</th>
              <th>Weight</th>
            </tr>
          </thead>
          <tbody>
            {g.terms.map((t) =>
              t.components.map((c, i) => (
                <tr key={`${t.name}-${i}`}>
                  {i === 0 && (
                    <td rowSpan={t.components.length} style={{ fontWeight: 700 }}>
                      {t.name}
                      {g.final_mode === "weighted" && <div className="small muted">{round(t.weight)}% of final</div>}
                    </td>
                  )}
                  <td>
                    {c.name}
                    {c.detail && <div className="small muted">{c.detail}</div>}
                  </td>
                  <td>{round(c.weight)}%</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      <ul className="small" style={{ marginTop: ".6rem" }}>
        {gradingFormulas(g).map((f) => (
          <li key={f.term}>{f.formula}</li>
        ))}
        <li>
          <strong>{finalFormula(g)}</strong>
        </li>
      </ul>
      {g.note && <p className="small muted">{g.note}</p>}
    </div>
  );
}
