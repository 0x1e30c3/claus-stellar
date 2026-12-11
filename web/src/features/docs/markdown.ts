// Cutting markdown into the pieces the docs pages are made of. Pure: no
// files, no rendering. Headings inside fenced code are not headings (setup.md
// has `# Route 1` lines inside shell blocks), so every walk tracks fences.

const FENCE = /^\s*(```|~~~)/;

/** Drops a leading `---` front matter block (SKILL.md has one). */
export function stripFrontMatter(md: string): string {
  if (!md.startsWith("---\n")) return md;
  const end = md.indexOf("\n---", 4);
  return end === -1 ? md : md.slice(end + 4).replace(/^\n+/, "");
}

export type Split = {
  /** Before the first `## `, without the `# ` title line. */
  preamble: string;
  sections: { heading: string; body: string }[];
};

/** Splits a file at its `## ` headings, outside code. */
export function splitSections(md: string): Split {
  const lines = stripFrontMatter(md).split("\n");
  let inFence = false;
  let titleDropped = false;
  const preamble: string[] = [];
  const sections: { heading: string; lines: string[] }[] = [];
  for (const line of lines) {
    if (FENCE.test(line)) inFence = !inFence;
    if (!inFence && /^## /.test(line)) {
      sections.push({ heading: line.slice(3).trim(), lines: [] });
      continue;
    }
    if (
      !inFence &&
      !titleDropped &&
      sections.length === 0 &&
      /^# /.test(line)
    ) {
      titleDropped = true;
      continue;
    }
    if (sections.length === 0) preamble.push(line);
    else sections[sections.length - 1].lines.push(line);
  }
  return {
    preamble: preamble.join("\n").trim(),
    sections: sections.map((s) => ({
      heading: s.heading,
      body: s.lines.join("\n").trim(),
    })),
  };
}

/** GitHub-style heading anchors: lower case, punctuation gone, spaces to dashes. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[`*_~[\]()"'.:,;!?/\\@#$%^&+=<>{}|]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

/** Gives repeated anchors a numeric suffix, as GitHub does. */
export function uniqueSlugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = slugify(text) || "section";
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}-${n}`;
  };
}

/** `a/b/../c.md` → `a/c.md`, for links relative to a file in the repository. */
export function resolveRelative(fromFile: string, target: string): string {
  const parts = fromFile.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

/** Markdown to plain words, for the search index. */
export function plainText(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_|]/g, " ")
    .replace(/-{3,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
