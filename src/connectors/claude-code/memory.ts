import { lstat, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Fact, Found, LeftOut, Source } from "../../core/types.ts";
import { NOT_A_KEY } from "../../guard/keys.ts";
import { noteWithKey } from "../../guard/scanner.ts";
import { decodeExactly, readOrNull, readTree, splitFrontmatter } from "../files.ts";
import { isHome, nameOf, readProjects } from "./projects.ts";

const AI = "claude-code";
/** A passage longer than this is kept whole, as one note. */
const LONG = 500;

export interface Memory {
  found: Found[];
  leftOut: LeftOut[];
  /** Whether the file a fact came from was looked at this time. Also true when it's gone by now. */
  wasRead: (source: Source) => boolean;
  /** Folders of projects where a line was held back. What seems to be gone there may be that line. */
  held: Set<string>;
}

/** Reads what Claude Code remembers, one fact per bullet or short paragraph, in the words that stand there. */
export async function collectMemory(realHome: string, today: string): Promise<Memory> {
  const root = join(realHome, ".claude/projects");
  const memory: Memory = { found: [], leftOut: [], wasRead: () => false, held: new Set() };
  const unread = new Set<string>();
  memory.wasRead = (source) => source.ai === AI && source.ref.startsWith("projects/") && !unread.has("") && !unread.has(source.ref.split("/")[1] ?? "") && !unread.has(source.ref.replace(/#\d+$/, ""));

  const settings = decodeExactly((await readOrNull(join(realHome, ".claude/settings.json")).catch(() => null)) ?? new Uint8Array());
  if (settings?.includes('"autoMemoryDirectory"')) unread.add(""); // the old folder says nothing any more
  if (settings?.includes('"autoMemoryDirectory"')) memory.leftOut.push({ item: "memory", reason: "Your settings keep memory in another folder (autoMemoryDirectory). Hermitcrab doesn't read that yet." });

  const projects = await readdir(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") {
      unread.add("");
      memory.leftOut.push({ item: "memory", reason: "The folder with Claude Code's memory couldn't be read." });
    }
    return [];
  });
  if ((await readdir(join(realHome, ".claude/agent-memory")).catch(() => [])).length > 0) memory.leftOut.push({ item: "memory of your subagents", reason: "Codex's subagents have no memory of their own, so it isn't moved." });
  const { homes } = await readProjects(realHome);
  for (const slug of projects.sort()) {
    const folder = join(root, slug, "memory");
    const project = nameOf(slug, homes);
    const kind = await folderKind(folder);
    if (kind === "none") continue;
    if (kind === "unreadable") {
      unread.add(slug);
      memory.leftOut.push({ item: `memory of ${project}`, reason: "Its folder couldn't be read." });
      continue;
    }
    const files = await readTree(folder, `memory of ${project}`, memory.leftOut, () => unread.add(slug));
    for (const [path, entry] of files) {
      if (!/\.md$/i.test(path)) {
        memory.leftOut.push({ item: `memory of ${project}: ${path}`, reason: "Only Markdown files are read." });
        continue;
      }
      const ref = `projects/${slug}/memory/${path}`;
      const text = decodeExactly(entry.bytes);
      if (text === null) {
        unread.add(ref);
        memory.leftOut.push({ item: `memory of ${project}: ${path}`, reason: "It couldn't be read as text." });
        continue;
      }
      const { data, body } = splitFrontmatter(text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n"));
      const type = String(data.type ?? (data.metadata as { type?: unknown } | undefined)?.type ?? "");
      // Feedback is about the work it was given in. What was said in the home folder isn't about one project.
      const about = type === "user" || (type === "feedback" && isHome(slug, homes));
      for (const [n, { text: passage, under, own }] of passages(body, path === "MEMORY.md").entries()) {
        if (await noteWithKey(under ? `${under}: ${passage}` : passage)) {
          memory.held.add(slug);
          memory.leftOut.push({ item: `memory of ${project}: ${path}, item ${n + 1}`, reason: `It looks like it holds a key, so it was held back. If it doesn't, add ${NOT_A_KEY} to that line.` });
          continue;
        }
        memory.found.push({ text: passage, ...(under && { under }), kind: kindOf(type, passage, own), scope: about ? "all" : `project:${project}`, source: { ai: AI, ref: `${ref}#${n}`, date: today }, project });
      }
    }
  }
  return memory;
}

function kindOf(type: string, text: string, length = text.length): Fact["kind"] {
  if (length > LONG) return "note";
  if (type === "feedback") return "instruction";
  if (type === "project") return "project";
  if (type === "user") return /^\W*(?:(?:i|the user|user)\s+)?(?:strongly\s+)?(?:prefers?|likes?|wants?)\b/i.test(text) ? "preference" : "fact";
  return "note";
}

/** A folder that isn't there is "none". One that's there but can't be opened may still hold facts. */
async function folderKind(path: string): Promise<"folder" | "none" | "unreadable"> {
  try {
    await lstat(path);
  } catch (error) {
    return ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "") ? "none" : "unreadable";
  }
  return stat(path).then((info) => (info.isDirectory() ? "folder" : "none"), () => "unreadable");
}

const BULLET = /^( *)(?:[-*+]|\d+[.)])\s+/;
const HEADING = /^#{1,6}\s+(.*?)\s*#*\s*$/;
const LABEL = /^\*\*[^*]{1,40}:?\*\*:?/;
/** Like **Why:**. After a list, bold words without a colon can be a rule of their own. */
const REASON = /^\*\*[^*]{1,40}(?::\*\*|\*\*:)/;
const INDEX_LINE = /^\s*(?:[-*+]|\d+[.)])\s*\[[^\]]*\]\([^)]*\.md\)/i;

interface Passage {
  text: string;
  under?: string;
  /** How long a bullet is without the reasons below it. */
  own?: number;
}

/**
 * Cuts a text into bullets and paragraphs, each with the heading above it.
 * What belongs together stays together: code, a paragraph with a label like **Why:** and what it explains,
 * sub-bullets, and a list with the line that leads into it ("Don't:").
 */
export function passages(body: string, isIndex: boolean): Passage[] {
  const out: Passage[] = [];
  let lines: string[] = [];
  let under = "";
  let fence = "";
  let gap = false; // an empty line since the last text
  let mode: "text" | "bullet" | "list" | "skip" = "text"; // "list": a lead-in line with its bullets
  let lead = 0; // how far the current bullet itself is set in
  let inner = 0; // how far the text inside it is
  let bare: number | undefined; // the length of the bullet that the reasons below belong to

  const flush = () => {
    const text = lines.join("\n").trim();
    if (text) out.push({ text, ...(under && { under }), ...(bare !== undefined && { own: bare }) });
    lines = [];
    bare = undefined;
    mode = "text";
  };
  const append = (line: string) => {
    if (gap && lines.length > 0) lines.push("");
    lines.push(line);
  };
  for (const line of body.split("\n")) {
    const setIn = /^ */.exec(line)?.[0].length ?? 0;
    const own = mode === "bullet" ? line.slice(Math.min(setIn, inner)) : line;
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence || mark) {
      append(own);
      if (mark && (!fence || (mark.startsWith(fence) && line.trim() === mark))) fence = fence ? "" : mark;
      gap = false;
      continue;
    }
    if (!line.trim()) {
      gap = true;
      continue;
    }
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(line);
    if (heading) {
      flush();
      under = heading[1] ?? "";
    } else if (/^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) flush();
    else if (mode === "list" && (bullet || setIn > 0 || !gap)) append(line);
    else if (mode === "bullet" && setIn > lead) append(own);
    else if (bullet) {
      if (mode === "text" && lines.at(-1)?.trimEnd().endsWith(":")) {
        mode = "list";
        append(line);
      } else {
        flush();
        if (isIndex && INDEX_LINE.test(line)) mode = "skip";
        else {
          mode = "bullet";
          lead = setIn;
          inner = bullet[0].length;
          lines.push(line.slice(inner));
        }
      }
    } else if (mode === "skip" && !gap) {
      // The rest of a link line in the index.
    } else if (!gap) append(own);
    else if (mode !== "skip" && lines.length > 0 && (mode === "text" && bare === undefined ? LABEL : REASON).test(line)) {
      if (mode !== "text") bare = lines.join("\n").trim().length;
      append(line);
      mode = "text"; // the next bullet is one of its own
    } else {
      flush();
      lines.push(line);
    }
    gap = false;
  }
  flush();
  return out;
}
