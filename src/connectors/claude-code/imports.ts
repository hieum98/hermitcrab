import { readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import type { LeftOut } from "../../core/types.ts";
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

/**
 * Codex doesn't know Claude Code's `@path` lines, so each one is replaced by the file's text.
 * A file arrives once, even when several lines or a loop ask for it: `seen` holds the files that already did.
 */
export async function inlineImports(file: string, home: string, seen = new Set<string>()): Promise<Inlined> {
  const leftOut: LeftOut[] = [];
  const state = { unread: false, ours: [] as string[] };
  const top = await realpath(home);
  seen.add(await realpath(file));

  /** The file a path means, or why it can't be used. */
  const find = async (path: string, from: string): Promise<{ real: string } | { reason: string }> => {
    const plain = path.replaceAll("\\ ", " ");
    const full = plain.startsWith("~/") ? join(home, plain.slice(2)) : isAbsolute(plain) ? plain : resolve(dirname(from), plain);
    const real = await realpath(full).catch(() => null);
    if (!real) return { reason: "There's no such file. The line was kept as it is." };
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
    let fence = "";
    for (const line of lines) {
      const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (mark && (!fence || (mark.startsWith(fence) && line.trim() === mark))) fence = fence ? "" : mark;
      const wanted = fence || mark ? undefined : OWN_LINE.exec(line)?.[1];
      if (!wanted) {
        out.push(line);
        if (!fence && !mark) await mention(line, path);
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
    return out.join("\n");
  };

  /** Claude Code also loads a file named inside a sentence. Pulling it in there would break the sentence. */
  const mention = async (line: string, from: string): Promise<void> => {
    for (const [, path = ""] of line.replace(/`[^`]*`/g, "").matchAll(IN_SENTENCE)) {
      const found = await find(path, from);
      if ("real" in found && !seen.has(found.real)) leftOut.push({ item: `@${path}`, reason: "It's named inside a sentence, so its text wasn't pulled in. Codex won't load it." });
    }
  };

  const text = await expand(file, 0);
  return { text, leftOut, ...(state.unread ? { unread: true } : {}), ...(state.ours.length > 0 ? { ours: state.ours } : {}) };
}
