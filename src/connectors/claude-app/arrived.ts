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
  /** As the user accepted it, or gone as it should be. */
  there: Todo[];
  missing: Todo[];
  /** In other words. */
  different: { todo: Todo; reads: string }[];
  /** What should be gone and still stands there. */
  lingering: { todo: Todo; old: string }[];
}

/** Looks for each line in what Claude says it remembers. `others` are more texts that should stand there. */
export function whatArrived(todos: Todo[], memory: string, others: string[]): Arrived {
  const lines = memory.split("\n").map((line) => line.trim().replace(/^(?:[-*•#]+|\d+[.)])\s+/, "").replace(/^\[?\d{4}-\d\d-\d\d\]?[\s:–-]*/, "")).filter(Boolean);
  // An export of Claude's memory is written in paragraphs.
  const known = [...new Set([...lines, ...lines.flatMap((line) => line.split(/(?<=[.!?])\s+/))])].map((text) => ({ text, shape: shapeOf(text) }));
  const best = (text: string) => {
    const shape = shapeOf(text);
    return known.map((k) => ({ text: k.text, share: closeness(shape, k.shape) })).sort((a, b) => b.share - a.share)[0] ?? { text: "", share: 0 };
  };
  /** A line with all the words of a short one: "The user likes rye bread a lot" still says "Likes rye bread". */
  const holding = (text: string) => {
    const words = shapeOf(text).words;
    const line = words.length > 1 && known.find(({ shape }) => words.every((word) => shape.words.includes(word)));
    return line ? { text: line.text, share: 1 } : null;
  };
  const wanted = [...others, ...todos.flatMap((todo) => (todo.add ? [todo.add.text] : []))].map(shapeOf);
  const got: Arrived = { there: [], missing: [], different: [], lingering: [] };
  for (const todo of todos) {
    const old = todo.old === undefined ? null : (holding(todo.old) ?? best(todo.old));
    // A line that fits something else better isn't the old one.
    const isOldThere = old !== null && old.share > 0 && !wanted.some((shape) => closeness(shape, shapeOf(old.text)) === 1 || closeness(shape, shapeOf(old.text)) > old.share);
    if (isOldThere) got.lingering.push({ todo, old: todo.old ?? "" });
    if (!todo.add) {
      if (!isOldThere) got.there.push(todo);
      continue;
    }
    const now = best(todo.add.text);
    if (now.share === 1) got.there.push(todo);
    else if (now.share > 0 && !(isOldThere && now.text === old?.text)) got.different.push({ todo, reads: now.text });
    else if (!isOldThere) got.missing.push(todo);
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
