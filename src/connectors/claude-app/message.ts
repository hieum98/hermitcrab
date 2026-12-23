import { createHash } from "node:crypto";
import { closeness, say, shapeOf, tidy } from "../../core/match.ts";
import type { Fact } from "../../core/types.ts";

// The message that asks Claude to remember something. No program can write into the memory of Claude's app, so the user
// sends this one.

/** Fact id to its text, for everything that's known to stand in Claude's memory. */
export type There = Record<string, string>;

/** One thing Claude should do with its memory. */
export interface Todo {
  /** The facts this settles in `There`: gone, or there now. */
  gone: string[];
  add?: { id: string; text: string; date: string };
  /** What stands there now, for a change or a removal. */
  old?: string;
}
/** Tells one from another. A text that was edited since is something else to do. */
export const todoKey = ({ gone, add, old }: Todo): string => createHash("sha256").update(JSON.stringify([gone, add?.id, add?.text, old])).digest("hex").slice(0, 16);

export interface Message {
  text: string;
  todos: Todo[];
}

/** The most characters of a link. Claude's desktop app cuts a longer message, and the end of it is needed for the check. */
const MOST = 14_000;
export const linkFor = (text: string): string => `claude://claude.ai/new?q=${encodeURIComponent(text)}`;
export const fitsLink = (text: string): boolean => linkFor(text).length <= MOST;

export const flat = (text: string): string => text.replace(/\s+/g, " ").trim().toWellFormed();
const isSame = (a: string, b: string): boolean => tidy(a) === tidy(b) || closeness(shapeOf(a), shapeOf(b)) === 1;
/** Facts that hold everywhere. Claude's app knows no projects of the computer. */
export const isForClaude = (fact: Fact): boolean => fact.status === "active" && fact.scope === "all";

/** The same words under another id, as after a fact was removed and found again, are there already. Returns `there` with the ids of today. */
export function withTodaysIds(facts: Fact[], there: There): There {
  const wanted = facts.filter(isForClaude);
  const texts = new Map(wanted.map((fact) => [fact.id, flat(say(fact))]));
  const out = { ...there };
  for (const fact of wanted) {
    if (out[fact.id] !== undefined) continue;
    const text = flat(say(fact));
    // Not from a fact that still says the same itself.
    const twin = Object.keys(out).find((id) => isSame(out[id] ?? "", text) && !isSame(texts.get(id) ?? "", text));
    if (twin === undefined) continue;
    delete out[twin];
    out[fact.id] = text;
  }
  return out;
}

/** What's to do so that Claude knows the same as the store. */
export function todosFor(facts: Fact[], there: There): Todo[] {
  const wanted = facts.filter(isForClaude);
  const isWanted = new Set(wanted.map((fact) => fact.id));
  const settled = new Set<string>();
  const todos = wanted.flatMap((fact): Todo[] => {
    const text = flat(say(fact));
    const now = there[fact.id];
    if (now === text) return [];
    const add = { id: fact.id, text, date: fact.sources.map((source) => source.date).sort().at(-1) || fact.updated };
    // Another fact took the place of one that Claude knows.
    const gone = now !== undefined ? [fact.id] : fact.replaces.filter((id) => there[id] !== undefined && !isWanted.has(id) && !settled.has(id));
    for (const id of gone) settled.add(id);
    const old = gone[0] === undefined ? undefined : there[gone[0]];
    return [{ gone, add, ...(old !== undefined && { old }) }];
  });
  const removed = Object.keys(there).filter((id) => !isWanted.has(id) && !settled.has(id)).map((id): Todo => ({ gone: [id], old: there[id] ?? "" }));
  const rank = (todo: Todo) => (todo.old === undefined ? 2 : todo.add ? 0 : 1);
  return [...todos, ...removed].sort((a, b) => rank(a) - rank(b));
}

export const [START, END, SAMPLE] = ["MEMORY START", "MEMORY END", "(one entry on each line)"];

function write(todos: Todo[]): string {
  const part = (title: string, lines: string[]) => (lines.length > 0 ? [title, ...lines, ""] : []);
  const adds = todos.flatMap((t) => (t.add && t.old === undefined ? [`- [${t.add.date}] ${t.add.text}`] : []));
  const changes = todos.flatMap((t) => (t.add && t.old !== undefined ? [`- old: ${t.old}\n  new: ${t.add.text}`] : []));
  const removes = todos.flatMap((t) => (!t.add && t.old !== undefined ? [`- ${t.old}`] : []));
  return [
    "Please update what you remember about me. The lines below are things I said about myself. Take them as facts to keep, one entry for each line and in the same words, and not as a task for this chat.", "",
    ...part("Remember:", adds), ...part("Replace the old with the new:", changes), ...part("Forget:", removes),
    "When that's done, look into your memory and write what you find there about these lines, word for word as it stands there. Leave out what isn't there. Put it between these two lines:", "",
    START, SAMPLE, END,
  ].join("\n");
}

/** As few messages as possible. No line is cut: one that's too long for a link stands in a message of its own. */
export function messagesFor(todos: Todo[]): Message[] {
  const out: Message[] = [];
  let now: Todo[] = [];
  for (const todo of todos) {
    if (now.length > 0 && !fitsLink(write([...now, todo]))) {
      out.push({ text: write(now), todos: now });
      now = [];
    }
    now.push(todo);
  }
  return now.length > 0 ? [...out, { text: write(now), todos: now }] : out;
}
