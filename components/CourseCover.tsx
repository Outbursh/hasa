import type { Course } from "@/lib/types";

// Banig-pattern covers for courses without a picture: the colour comes from the course code, so it stays the same.
const TONES = ["#24302b", "#1d4f4a", "#5a2e22", "#2f3a56", "#4a3b1f", "#3b2f4a"];

function tone(code: string) {
  // FNV-1a: small changes in the code (CE 212 vs SCI 8) land on different colours
  let h = 2166136261;
  for (const ch of code.toUpperCase()) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x45d9f3b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return TONES[Math.floor((h / 4294967296) * TONES.length)]; // high bits: the low ones barely vary
}

/** A course's cover: the teacher's picture, or a patterned cover with the course code. `variant` sets the shape. */
export default function CourseCover({ course, variant = "card" }: { course: Pick<Course, "code" | "title" | "cover_url">; variant?: "card" | "banner" }) {
  if (course.cover_url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={`course-cover ${variant}`} src={course.cover_url} alt="" loading="lazy" />;
  }
  return (
    <div className={`course-cover ${variant} generated`} style={{ backgroundColor: tone(course.code) }} aria-hidden="true">
      <span>{course.code}</span>
    </div>
  );
}
