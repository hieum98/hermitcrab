import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Fact, Found, LeftOut, Source } from "../../core/types.ts";
import { holdsKey } from "../../guard/keys.ts";
import { decodeExactly, readOrNull, readTree, splitFrontmatter } from "../files.ts";

const AI = "claude-code";
/** A passage longer than this is kept whole, as one note. */
const LONG = 500;

export interface Memory {
  found: Found[];
  leftOut: LeftOut[];
  /** Whether the file a fact came from was looked at this time. Also true when it's gone by now. */
  wasRead: (source: Source) => boolean;
}

/** Reads what Claude Code remembers, one fact per bullet or short paragraph, in the words that stand there. */
export async function collectMemory(realHome: string, today: string): Promise<Memory> {
  const root = join(realHome, ".claude/projects");
  const memory: Memory = { found: [], leftOut: [], wasRead: () => false };
  const unread = new Set<string>();
  memory.wasRead = (source) => source.ai === AI && source.ref.startsWith("projects/") && !unread.has("") && !unread.has(source.ref.split("/")[1] ?? "") && !unread.has(source.ref.replace(/#\d+$/, ""));

  const settings = decodeExactly((await readOrNull(join(realHome, ".claude/settings.json")).catch(() => null)) ?? new Uint8Array());
  if (settings?.includes('"autoMemoryDirectory"')) memory.leftOut.push({ item: "memory", reason: "Your settings keep memory in another folder (autoMemoryDirectory). Hermitcrab doesn't read that yet." });

  const projects = await readdir(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") {
      unread.add("");
      memory.leftOut.push({ item: "memory", reason: "The folder with Claude Code's memory couldn't be read." });
    }
    return [];
  });
  const homeSlug = realHome.replace(/[^A-Za-z0-9]/g, "-");
  for (const slug of projects.sort()) {
    const folder = join(root, slug, "memory");
    if (!(await stat(folder).then((info) => info.isDirectory(), () => false))) continue;
    // Claude Code names the folder after the project's path, with a dash for every other sign.
    const project = (slug.startsWith(homeSlug) ? slug.slice(homeSlug.length) : slug).replace(/^-+|-+$/g, "") || "home";
    const files = await readTree(folder, `memory of ${project}`, memory.leftOut, () => unread.add(slug));
    for (const [path, entry] of files) {
      if (!path.endsWith(".md")) continue;
      const ref = `projects/${slug}/memory/${path}`;
      const text = decodeExactly(entry.bytes);
      if (text === null) {
        unread.add(ref);
        memory.leftOut.push({ item: `memory of ${project}: ${path}`, reason: "It couldn't be read as text." });
        continue;
      }
      const { data, body } = splitFrontmatter(text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"));
      const type = String(data.type ?? (data.metadata as { type?: unknown } | undefined)?.type ?? "");
      const about = type === "user" || type === "feedback";
      passages(body, path === "MEMORY.md").forEach((passage, n) => {
        if (holdsKey(passage)) {
          memory.leftOut.push({ item: `memory of ${project}: ${path}, item ${n + 1}`, reason: "It looks like it holds a key, so it was held back." });
          return;
        }
        memory.found.push({ text: passage, kind: kindOf(type, passage), scope: about ? "all" : `project:${project}`, source: { ai: AI, ref: `${ref}#${n}`, date: today } });
      });
    }
  }
  return memory;
}

function kindOf(type: string, text: string): Fact["kind"] {
  if (text.length > LONG) return "note";
  if (type === "feedback") return "instruction";
  if (type === "project") return "project";
  if (type === "user") return /^\W*(?:(?:i|the user|user)\s+)?(?:strongly\s+)?(?:prefers?|likes?|wants?)\b/i.test(text) ? "preference" : "fact";
  return "note";
}

const BULLET = /^( {0,3})(?:[-*+]|\d+[.)])(\s+)/;

/** Cuts a text into bullets and paragraphs. Code, and a paragraph with a bold label like **Why:**, stay with what they explain. */
export function passages(body: string, isIndex: boolean): string[] {
  const out: string[] = [];
  let current: string[] = [];
  let indent = 0; // of the text inside a bullet
  let fence = "";
  let gap = false; // an empty line since the last text
  const flush = () => {
    const text = current.join("\n").trim();
    if (text) out.push(text);
    current = [];
    indent = 0;
  };
  for (const line of body.split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    const inner = indent > 0 && /^\s/.test(line) ? line.replace(new RegExp(`^\\s{1,${indent}}`), "") : line;
    if (fence || mark) {
      if (!fence && gap && current.length > 0) current.push("");
      if (mark && (!fence || (mark.startsWith(fence) && line.trim() === mark))) fence = fence ? "" : mark;
      current.push(inner);
      gap = false;
      continue;
    }
    if (!line.trim()) {
      gap = true;
      continue;
    }
    if (/^#{1,6}\s/.test(line) || /^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush(); // headings and rules sort the text, and aren't facts themselves
      gap = false;
      continue;
    }
    const bullet = BULLET.exec(line);
    const nested = indent > 0 && /^\s+/.exec(line)?.[0].length === indent;
    if (bullet && !nested) {
      flush();
      if (!isIndex || !/^\s*(?:[-*+]|\d+[.)])\s*\[[^\]]*\]\([^)]*\.md\)/.test(line)) {
        indent = bullet[0].length;
        current.push(line.slice(indent));
      }
    } else if (gap && current.length > 0 && (indent > 0 ? /^\s/.test(line) : /^\*\*[^*]{1,40}:?\*\*:?/.test(line))) current.push("", inner);
    else if (gap) {
      flush();
      current.push(line);
    } else current.push(inner);
    gap = false;
  }
  flush();
  return out;
}
