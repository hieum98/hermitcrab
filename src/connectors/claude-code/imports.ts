import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { codeLines } from "../../core/fixes.ts";
import type { LeftOut } from "../../core/types.ts";
import { holdsKnownKey } from "../../guard/keys.ts";
import { decodeExactly, splitFrontmatter, withoutOurs } from "../files.ts";

const MAX_DEPTH = 4;
const OWN_LINE = /^ {0,3}@((?:\\ |\S)+)\s*$/;
const IN_SENTENCE = /(?:^|[\s(])@([\w~./-]*[\w-])/g;

export interface Inlined {
  text: string;
  leftOut: LeftOut[];
  /** Set when a file that was asked for couldn't be read. */
  unread?: boolean;
  /** What Hermitcrab wrote earlier and was taken out again, because a line or a link leads to Codex's AGENTS.md. */
  ours?: string[];
}

/** The files a file pulls in, by the names that stand there. A name that's no file, like "@alice", isn't one. */
export async function namesPulledIn(file: string, home: string): Promise<string[]> {
  const lines = (decodeExactly(await readFile(file)) ?? "").split(/\r?\n/);
  const inCode = codeLines(lines);
  const names = lines.flatMap((line, n) => (inCode.has(n) ? [] : [OWN_LINE.exec(line)?.[1] ?? "", ...[...line.replace(/`[^`]*`/g, "").matchAll(IN_SENTENCE)].map((match) => match[1] ?? "")]));
  const isFile = (name: string) => {
    const plain = name.replaceAll("\\ ", " ");
    return stat(plain.startsWith("~/") ? join(home, plain.slice(2)) : resolve(dirname(file), plain)).then((info) => info.isFile(), () => false);
  };
  const found: string[] = [];
  for (const name of new Set(names.filter((name) => name && !holdsKnownKey(name)))) if (await isFile(name)) found.push(name);
  return found;
}

/**
 * Codex doesn't know Claude Code's `@path`, so the file's text goes in its place. Claude Code also loads a file that's
 * named inside a sentence. Its text can't stand there, so it follows at the end, under a line that names it.
 * A file arrives once, even when several lines or a loop ask for it: `seen` holds the files that already did.
 */
export async function inlineImports(file: string, home: string, seen = new Set<string>()): Promise<Inlined> {
  const leftOut: LeftOut[] = [];
  const state = { unread: false, ours: [] as string[] };
  const top = await realpath(home);
  seen.add(await realpath(file));

  /** The file a path means, or why it can't be used. */
  const find = async (path: string, from: string): Promise<{ real: string } | { reason: string; missing?: true }> => {
    const plain = path.replaceAll("\\ ", " ");
    const full = plain.startsWith("~/") ? join(home, plain.slice(2)) : isAbsolute(plain) ? plain : resolve(dirname(from), plain);
    const real = await realpath(full).catch(() => null);
    if (!real) return { reason: "There's no such file. The line was kept as it is.", missing: true };
    if (!real.startsWith(top + sep)) return { reason: "The file is outside your home folder, so it wasn't read. The line was kept as it is." };
    return { real };
  };

  const expand = async (path: string, depth: number): Promise<string> => {
    const whole = decodeExactly(await readFile(path));
    if (whole === null) throw new Error("not text");
    // A file that's pulled in brings its text, not the settings at its top.
    const own = withoutOurs(depth === 0 ? whole : splitFrontmatter(whole).body);
    state.ours.push(...own.setup);
    if (own.broken) {
      state.unread = true;
      leftOut.push({ item: "AGENTS.md", reason: "A line of Hermitcrab's in it is missing, so nobody can tell where its part ends. Delete that part and run this again." });
    }
    const lines = own.text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n");
    const out: string[] = [];
    const named: string[] = [];
    let fence = "";
    let list = false; // inside a list, four spaces mean a deeper item and not an example
    let code = false; // an example set in by four spaces, which can only start after an empty line
    let blank = true;
    for (const line of lines) {
      const deep = /^(?: {4}|\t)/.test(line);
      if (line.trim()) {
        if (/^\s*(?:[-*+]|\d+[.)])\s/.test(line) && (list || !deep)) list = true;
        else if (/^\S/.test(line) && blank) list = false;
        code = deep && !list && (blank || code);
      }
      blank = !line.trim();
      const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (mark && (!fence || (mark.startsWith(fence) && line.trim() === mark))) fence = fence ? "" : mark;
      const wanted = fence || mark ? undefined : OWN_LINE.exec(line)?.[1];
      if (!wanted) {
        out.push(line);
        if (!fence && !mark && !code) named.push(...[...line.replace(/`[^`]*`/g, "").matchAll(IN_SENTENCE)].map((match) => match[1] ?? ""));
        continue;
      }
      const found = await find(wanted, path);
      if ("reason" in found) {
        leftOut.push({ item: `@${wanted}`, reason: found.reason });
        out.push(line);
      } else if (seen.has(found.real)) {
        continue;
      } else if (depth === MAX_DEPTH) {
        leftOut.push({ item: `@${wanted}`, reason: `It's more than ${MAX_DEPTH} files deep, which is where Claude Code stops too.` });
        out.push(line);
      } else {
        seen.add(found.real);
        const text = await expand(found.real, depth + 1).catch(() => null);
        if (text === null) {
          state.unread = true;
          leftOut.push({ item: `@${wanted}`, reason: "The file couldn't be read. The line was kept as it is." });
          out.push(line);
        } else out.push(...text.replace(/\n$/, "").split("\n"));
      }
    }
    let text = out.join("\n");
    for (const name of named) text += await follow(name, path, depth);
    return text;
  };

  /** What goes at the end for a file named inside a sentence. Nothing for a name that's no file, like "@alice". */
  const follow = async (name: string, from: string, depth: number): Promise<string> => {
    const found = await find(name, from);
    if ("reason" in found) {
      if (!found.missing) leftOut.push({ item: `@${name}`, reason: found.reason });
      return "";
    }
    if (seen.has(found.real) || !(await stat(found.real)).isFile()) return "";
    if (depth === MAX_DEPTH) {
      leftOut.push({ item: `@${name}`, reason: `It's more than ${MAX_DEPTH} files deep, which is where Claude Code stops too.` });
      return "";
    }
    seen.add(found.real);
    const got = await expand(found.real, depth + 1).catch((error: NodeJS.ErrnoException) => {
      if (error.code) state.unread = true; // not opened this time, so nobody may take it for removed
      leftOut.push({ item: `@${name}`, reason: "The file couldn't be read as text. The line that names it was kept." });
      return "";
    });
    if (!got.trim()) return "";
    const fence = "`".repeat(Math.max(3, ...(got.match(/`{3,}/g) ?? []).map((run) => run.length + 1)));
    const body = /\.(?:md|markdown|txt)$/i.test(found.real) ? got.trimEnd() : `${fence}\n${got.trimEnd()}\n${fence}`;
    return `\nThis is @${name}, named above:\n\n${body}\n`;
  };

  const text = await expand(file, 0);
  return { text, leftOut, ...(state.unread ? { unread: true } : {}), ...(state.ours.length > 0 ? { ours: state.ours } : {}) };
}
