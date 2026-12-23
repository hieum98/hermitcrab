import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { closeness, shapeOf } from "../../core/match.ts";
import { END, SAMPLE, START, type Todo } from "./message.ts";

/** What Claude wrote back, or null when this text isn't its answer. */
export function answerIn(text: string): string | null {
  const from = text.lastIndexOf(START);
  if (from < 0) return null;
  const rest = text.slice(from + START.length);
  const to = rest.indexOf(END);
  const answer = (to < 0 ? rest : rest.slice(0, to)).trim();
  // The request holds the two lines too.
  return answer === SAMPLE ? null : answer;
}

export interface Arrived {
  there: Todo[];
  /** Not found, or still there although it should be gone. */
  missing: Todo[];
  different: { todo: Todo; reads: string }[];
}

/** Looks for each line in what Claude says it remembers. */
export function whatArrived(todos: Todo[], memory: string): Arrived {
  const lines = memory.split("\n").map((line) => line.trim().replace(/^(?:[-*•#]+|\d+[.)])\s+/, "").replace(/^\[?\d{4}-\d\d-\d\d\]?[\s:–-]*/, "")).filter(Boolean);
  // An export of Claude's memory is written in paragraphs.
  const known = [...new Set([...lines, ...lines.flatMap((line) => line.split(/(?<=[.!?])\s+/))])].map((text) => ({ text, shape: shapeOf(text) }));
  const got: Arrived = { there: [], missing: [], different: [] };
  for (const todo of todos) {
    const shape = shapeOf(todo.add?.text ?? todo.old ?? "");
    const [best] = known.map((k) => ({ text: k.text, share: closeness(shape, k.shape) })).sort((a, b) => b.share - a.share);
    const isThere = best?.share === 1;
    if (!todo.add) (isThere ? got.missing : got.there).push(todo);
    else if (isThere) got.there.push(todo);
    else if (best && best.share > 0) got.different.push({ todo, reads: best.text });
    else got.missing.push(todo);
  }
  return got;
}

const MOST_BYTES = 20 * 1024 * 1024;

/** The newest export of Claude's memory in the Downloads folder that's younger than `since`: a ZIP that holds only Markdown. */
export async function findMemoryExport(home: string, since: number): Promise<{ name: string; text: string } | null> {
  const folder = join(home, "Downloads");
  const files = await Promise.all((await readdir(folder).catch(() => [])).filter((name) => /\.zip$/i.test(name)).map(async (name) => ({ name, info: await stat(join(folder, name)).catch(() => null) })));
  for (const { name, info } of files.sort((a, b) => (b.info?.mtimeMs ?? 0) - (a.info?.mtimeMs ?? 0))) {
    if (!info?.isFile() || info.mtimeMs < since || info.size > MOST_BYTES) continue;
    const names: string[] = [];
    let total = 0;
    try {
      const got = unzipSync(await readFile(join(folder, name)), { filter: (file) => {
        if (file.name.endsWith("/")) return false;
        names.push(file.name);
        total += file.originalSize;
        return file.name.endsWith(".md") && total <= MOST_BYTES;
      } });
      if (names.length === 0 || !names.every((n) => n.endsWith(".md")) || !/claude|memor/i.test([name, ...names].join("\n"))) continue;
      return { name, text: Object.values(got).map((bytes) => new TextDecoder().decode(bytes)).join("\n") };
    } catch {
      // not a ZIP after all
    }
  }
  return null;
}
