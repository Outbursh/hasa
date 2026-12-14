"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import katex from "katex";
import type { Block, Grading } from "@/lib/types";
import GradingView from "@/components/GradingView";

/** Markdown with $inline$ and $$display$$ math. Raw HTML is never rendered. */
export function Markdown({ children }: { children: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeKatex]}
      skipHtml
      components={{
        a: ({ href, children: c }) => (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {c}
          </a>
        ),
      }}
    >
      {children}
    </ReactMarkdown>
  );
}

function Equation({ latex }: { latex: string }) {
  if (!latex.trim()) return null;
  const html = katex.renderToString(latex, { displayMode: true, throwOnError: false, trust: false, strict: "ignore" });
  return <div className="equation" dangerouslySetInnerHTML={{ __html: html }} />;
}

const calloutLabel = { note: "Note", tip: "Tip", warning: "Watch out" } as const;

export default function LessonBlocks({ blocks, grading }: { blocks: Block[]; grading?: Grading | null }) {
  if (!blocks?.length) return <p className="muted">This lesson has no content yet.</p>;
  return (
    <div className="lesson-body">
      {blocks.map((b) => {
        switch (b.type) {
          case "heading":
            return b.level === 3 ? <h3 key={b.id}>{b.text}</h3> : <h2 key={b.id}>{b.text}</h2>;
          case "text":
            return <Markdown key={b.id}>{b.md}</Markdown>;
          case "equation":
            return <Equation key={b.id} latex={b.latex} />;
          case "image":
            return b.url ? (
              <figure key={b.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={b.url} alt={b.alt || b.caption || ""} loading="lazy" />
                {b.caption && <figcaption>{b.caption}</figcaption>}
              </figure>
            ) : null;
          case "callout":
            return (
              <aside key={b.id} className={`callout ${b.tone}`}>
                <div className="callout-label">{calloutLabel[b.tone]}</div>
                <div>
                  <Markdown>{b.md}</Markdown>
                </div>
              </aside>
            );
          case "reveal":
            return (
              <details key={b.id} className="reveal">
                <summary>{b.label.trim() || "Show answer"}</summary>
                <div className="reveal-body">
                  <Markdown>{b.md}</Markdown>
                </div>
              </details>
            );
          case "divider":
            return <hr key={b.id} />;
          case "grading":
            return <GradingView key={b.id} grading={grading} />;
          default:
            return null;
        }
      })}
    </div>
  );
}
