export type PlatformRole = "student" | "teacher" | "admin";

export interface Profile {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  school: string | null;
  platform_role: PlatformRole;
  created_at: string;
}

export interface Course {
  id: string;
  owner_id: string;
  code: string;
  title: string;
  term: string | null;
  school: string | null;
  description: string | null;
  join_code: string;
  join_open: boolean;
  archived: boolean;
  created_at: string;
}

export interface Section {
  id: string;
  course_id: string;
  name: string;
}

export interface Week {
  id: string;
  course_id: string;
  number: number;
  title: string;
  summary: string | null;
  published: boolean;
}

export interface Lesson {
  id: string;
  week_id: string;
  course_id: string;
  position: number;
  title: string;
  blocks: Block[];
  published: boolean;
  updated_at: string;
}

export type Block =
  | { id: string; type: "heading"; text: string; level: 2 | 3 }
  | { id: string; type: "text"; md: string }
  | { id: string; type: "equation"; latex: string }
  | { id: string; type: "image"; url: string; alt: string; caption: string }
  | { id: string; type: "callout"; tone: "note" | "tip" | "warning"; md: string }
  | { id: string; type: "divider" };

export type BlockType = Block["type"];

export function displayName(p: Pick<Profile, "full_name" | "first_name" | "last_name" | "email"> | null | undefined): string {
  if (!p) return "Unknown";
  const joined = [p.first_name, p.last_name].filter(Boolean).join(" ").trim();
  return p.full_name?.trim() || joined || p.email || "Unknown";
}

export function newBlock(type: BlockType): Block {
  const id = Math.random().toString(36).slice(2, 10);
  switch (type) {
    case "heading":
      return { id, type, text: "", level: 2 };
    case "text":
      return { id, type, md: "" };
    case "equation":
      return { id, type, latex: "" };
    case "image":
      return { id, type, url: "", alt: "", caption: "" };
    case "callout":
      return { id, type, tone: "note", md: "" };
    case "divider":
      return { id, type };
  }
}
