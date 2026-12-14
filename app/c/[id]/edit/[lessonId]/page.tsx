"use client";

import Link from "next/link";
import { shrinkImage } from "@/lib/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { RequireAuth } from "@/lib/auth";
import { supabase, friendlyError } from "@/lib/supabase";
import LessonBlocks from "@/components/LessonBlocks";
import { confirmDialog } from "@/lib/dialog";
import { newBlock, type Block, type BlockType, type Grading, type Lesson } from "@/lib/types";

const ADDABLE: { type: BlockType; label: string }[] = [
  { type: "heading", label: "Heading" },
  { type: "text", label: "Text" },
  { type: "equation", label: "Equation" },
  { type: "image", label: "Image" },
  { type: "callout", label: "Callout" },
  { type: "reveal", label: "Hidden answer" },
  { type: "divider", label: "Divider" },
  { type: "grading", label: "Grading table" },
];

const AUTOSAVE_MS = 30_000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function AddRow({ onAdd }: { onAdd: (t: BlockType) => void }) {
  return (
    <div className="add-row">
      {ADDABLE.map((a) => (
        <button key={a.type} type="button" className="btn btn-ghost btn-small" onClick={() => onAdd(a.type)}>
          + {a.label}
        </button>
      ))}
    </div>
  );
}

function BlockFields({
  block,
  onChange,
  onUpload,
}: {
  block: Block;
  onChange: (b: Block) => void;
  onUpload: (file: File) => Promise<string | null>;
}) {
  const [uploading, setUploading] = useState(false);
  switch (block.type) {
    case "heading":
      return (
        <div className="row">
          <select value={block.level} onChange={(e) => onChange({ ...block, level: Number(e.target.value) as 2 | 3 })} style={{ width: "auto" }} aria-label="Heading size">
            <option value={2}>Large</option>
            <option value={3}>Small</option>
          </select>
          <input type="text" value={block.text} placeholder="Heading" onChange={(e) => onChange({ ...block, text: e.target.value })} style={{ flex: "1 1 200px" }} />
        </div>
      );
    case "text":
      return (
        <>
          <textarea value={block.md} placeholder={"Write in Markdown. **bold**, *italic*, lists with -, math with $x^2$ or $$\\frac{a}{b}$$"} onChange={(e) => onChange({ ...block, md: e.target.value })} />
          <div className="hint">Markdown and $math$ supported. HTML is not shown.</div>
        </>
      );
    case "equation":
      return (
        <>
          <textarea style={{ minHeight: "4rem" }} value={block.latex} placeholder={"LaTeX, e.g. C_t = \\alpha L (T - T_s)"} onChange={(e) => onChange({ ...block, latex: e.target.value })} />
          <div className="hint">Shown centered on its own line.</div>
        </>
      );
    case "image":
      return (
        <div className="stack">
          {block.url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={block.url} alt={block.alt} style={{ maxWidth: "100%", maxHeight: 220, borderRadius: 6 }} />
          )}
          <div className="row">
            <label className="btn btn-ghost btn-small" style={{ margin: 0 }}>
              {uploading ? "Uploading…" : block.url ? "Replace image" : "Upload image"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
                hidden
                disabled={uploading}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  setUploading(true);
                  const url = await onUpload(f);
                  setUploading(false);
                  if (url) onChange({ ...block, url });
                }}
              />
            </label>
            <span className="hint">PNG, JPG, GIF, WebP or SVG. Big phone photos are shrunk automatically.</span>
          </div>
          <input type="text" value={block.caption} placeholder="Caption (optional)" onChange={(e) => onChange({ ...block, caption: e.target.value })} />
          <input type="text" value={block.alt} placeholder="Describe the image for screen readers" onChange={(e) => onChange({ ...block, alt: e.target.value })} />
        </div>
      );
    case "callout":
      return (
        <>
          <select value={block.tone} onChange={(e) => onChange({ ...block, tone: e.target.value as "note" | "tip" | "warning" })} style={{ width: "auto", marginBottom: ".5rem" }} aria-label="Callout type">
            <option value="note">Note</option>
            <option value="tip">Tip</option>
            <option value="warning">Watch out</option>
          </select>
          <textarea style={{ minHeight: "4.5rem" }} value={block.md} placeholder="Markdown and $math$" onChange={(e) => onChange({ ...block, md: e.target.value })} />
        </>
      );
    case "reveal":
      return (
        <>
          <input type="text" value={block.label} placeholder="Button text (default: Show answer), e.g. Answer to 1" onChange={(e) => onChange({ ...block, label: e.target.value })} style={{ marginBottom: ".5rem" }} />
          <textarea style={{ minHeight: "4.5rem" }} value={block.md} placeholder="The answer or solution. Markdown and $math$. Students see it only when they tap the button." onChange={(e) => onChange({ ...block, md: e.target.value })} />
        </>
      );
    case "divider":
      return <hr style={{ border: "none", borderTop: "2px dashed var(--line)" }} />;
    case "grading":
      return <p className="small muted" style={{ margin: 0 }}>Shows this course&apos;s grading scheme (edit it in the course&apos;s Grading tab).</p>;
  }
}

function Editor() {
  const { id, lessonId } = useParams<{ id: string; lessonId: string }>();
  const router = useRouter();
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [title, setTitle] = useState("");
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [published, setPublished] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [openNotes, setOpenNotes] = useState(0);
  const [preview, setPreview] = useState(true);
  const [grading, setGrading] = useState<Grading | null>(null);

  // Refs so autosave and Ctrl+S always see the latest state.
  const state = useRef({ title, blocks, dirty, saving });
  state.current = { title, blocks, dirty, saving };

  useEffect(() => {
    let active = true;
    (async () => {
      const sb = supabase();
      const [l, t, c, rv] = await Promise.all([
        sb.from("hasa_lessons").select("*").eq("id", lessonId).eq("course_id", id).maybeSingle(),
        sb.rpc("hasa_is_teacher_of", { p_course: id }),
        sb.from("hasa_courses").select("grading").eq("id", id).maybeSingle(),
        sb.from("hasa_reviews").select("id", { count: "exact", head: true }).eq("lesson_id", lessonId).in("status", ["open", "teacher_replied"]),
      ]);
      if (!active) return;
      setOpenNotes(rv.count ?? 0);
      setGrading((c.data?.grading as Grading | undefined) ?? null);
      if (l.error) setError(friendlyError(l.error));
      const les = (l.data as Lesson | null) ?? null;
      setLesson(les);
      setAllowed(t.data === true);
      if (les) {
        setTitle(les.title);
        setBlocks(Array.isArray(les.blocks) ? les.blocks : []);
        setPublished(les.published);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [id, lessonId]);

  const save = useCallback(async () => {
    const s = state.current;
    if (s.saving || !s.dirty) return;
    setSaving(true);
    const { error: err } = await supabase()
      .from("hasa_lessons")
      .update({ title: s.title.trim() || "Untitled lesson", blocks: s.blocks })
      .eq("id", lessonId);
    setSaving(false);
    if (err) {
      setError(`Not saved: ${friendlyError(err)}`);
      return;
    }
    setError(null);
    // Only clear "unsaved" if nothing changed while the save was in flight.
    if (state.current.title === s.title && state.current.blocks === s.blocks) setDirty(false);
    setSavedAt(new Date());
  }, [lessonId]);

  useEffect(() => {
    const t = setInterval(() => {
      if (state.current.dirty) save();
    }, AUTOSAVE_MS);
    return () => clearInterval(t);
  }, [save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (state.current.dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [save]);

  function edit(next: Block[]) {
    setBlocks(next);
    setDirty(true);
  }
  function insertAt(i: number, type: BlockType) {
    const next = [...blocks];
    next.splice(i, 0, newBlock(type));
    edit(next);
  }
  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    edit(next);
  }
  async function remove(i: number) {
    const b = blocks[i];
    const hasContent = b.type !== "divider" && Object.entries(b).some(([k, v]) => k !== "id" && k !== "type" && typeof v === "string" && v.trim());
    if (hasContent && !(await confirmDialog("Remove this block? You can't undo this, but nothing is saved until the next save.", { confirmLabel: "Remove" }))) return;
    edit(blocks.filter((_, k) => k !== i));
  }

  async function upload(original: File): Promise<string | null> {
    // phone photos are shrunk in the browser first (lib/image.ts), so the 5 MB limit rarely matters
    const file = await shrinkImage(original);
    if (file.size > MAX_IMAGE_BYTES) {
      setError("That image is over 5 MB even after shrinking. Try a smaller picture.");
      return null;
    }
    const safe = file.name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "") || "image";
    const path = `${id}/${lessonId}/${Date.now()}-${safe}`;
    const sb = supabase();
    const { error: err } = await sb.storage.from("hasa-media").upload(path, file, { contentType: file.type, upsert: false });
    if (err) {
      setError(`Upload failed: ${friendlyError(err)}`);
      return null;
    }
    setError(null);
    return sb.storage.from("hasa-media").getPublicUrl(path).data.publicUrl;
  }

  async function togglePublish() {
    await save();
    const { error: err } = await supabase().from("hasa_lessons").update({ published: !published }).eq("id", lessonId);
    if (err) return setError(friendlyError(err));
    setPublished(!published);
  }

  if (loading) return <div className="center-note">Loading editor…</div>;
  if (!lesson || !allowed)
    return (
      <div className="narrow card">
        <h1>Can&apos;t edit this lesson</h1>
        <p>{error ?? "It doesn't exist, or you're not a teacher of this course."}</p>
        <Link className="btn btn-ghost" href={`/c/${id}`}>
          Back to the course
        </Link>
      </div>
    );

  const status = saving ? "Saving…" : dirty ? "Unsaved changes" : savedAt ? `Saved ${savedAt.toLocaleTimeString()}` : "All changes saved";

  return (
    <div>
      <div className="editor-bar">
        <div className="spread">
          <Link
            href={`/c/${id}?tab=content`}
            className="small"
            onClick={async (e) => {
              if (!dirty) return;
              e.preventDefault();
              if (await confirmDialog("You have unsaved changes. Leave without saving?", { confirmLabel: "Leave", danger: true })) {
                state.current.dirty = false;
                setDirty(false);
                router.push(`/c/${id}?tab=content`);
              }
            }}
          >
            ← Weeks &amp; lessons
          </Link>
          {openNotes > 0 && (
            <Link className="pill warn" href={`/c/${id}?tab=reviews`}>
              {openNotes} review note{openNotes === 1 ? "" : "s"} on this lesson
            </Link>
          )}
          <div className="row">
            <span className={`small ${dirty ? "error" : "muted"}`}>{status}</span>
            <label className="checkbox small">
              <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} /> Preview
            </label>
            <button className="btn btn-ghost btn-small" onClick={togglePublish}>
              {published ? "Unpublish" : "Publish"}
            </button>
            <button className="btn btn-accent btn-small" onClick={save} disabled={saving || !dirty}>
              Save
            </button>
          </div>
        </div>
        {error && <div className="notice bad">{error}</div>}
      </div>

      <div className={`editor ${preview ? "with-preview" : ""}`}>
        <div>
          <div className="field">
            <label htmlFor="title">Lesson title</label>
            <input
              id="title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
            />
            <div className="hint">{published ? "Published: students see this once its week is shown." : "Draft: students can't see it yet."} Saves every 30 seconds and on Ctrl+S.</div>
          </div>
          <AddRow onAdd={(t) => insertAt(0, t)} />
          {blocks.map((b, i) => (
            <div key={b.id}>
              <div className="block-card">
                <div className="block-head">
                  <span className="block-type">{ADDABLE.find((a) => a.type === b.type)?.label}</span>
                  <div className="row" style={{ gap: ".3rem" }}>
                    <button className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button className="icon-btn" aria-label="Move down" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button className="icon-btn" aria-label="Remove block" onClick={() => remove(i)}>
                      ✕
                    </button>
                  </div>
                </div>
                <BlockFields block={b} onChange={(nb) => edit(blocks.map((x, k) => (k === i ? nb : x)))} onUpload={upload} />
              </div>
              <AddRow onAdd={(t) => insertAt(i + 1, t)} />
            </div>
          ))}
          {!blocks.length && <p className="muted small">Add a block above to start writing.</p>}
        </div>
        {preview && (
          <div className="preview-pane">
            <h1>{title || "Untitled lesson"}</h1>
            <LessonBlocks blocks={blocks} grading={grading} />
          </div>
        )}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <RequireAuth>
      <Editor />
    </RequireAuth>
  );
}
