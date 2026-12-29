import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { collectClaudeCode } from "../connectors/claude-code/collect.ts";
import { collectMemory, type Memory } from "../connectors/claude-code/memory.ts";
import { readWritten } from "../apply/apply.ts";
import { say as factText } from "../core/match.ts";
import { sameEntry } from "../core/merge.ts";
import { joinServers, splitServers } from "../core/servers.ts";
import { UserError, type Contents, type Fact, type LeftOut, type Setup, type Store } from "../core/types.ts";
import { holdsKnownKey, NOT_A_KEY, textToScan } from "../guard/keys.ts";
import { keyLine, noteWithKey, scanForKeys } from "../guard/scanner.ts";
import { readState, writeState, type Agreed } from "../machine/state.ts";
import { compare, type Comparison, type Question } from "./compare.ts";
import { answerOf, type Answer, type Answers, type Decision } from "./review.ts";
import type { Desktop } from "../bridge/desktop.ts";
import type { Terminal } from "./run.ts";
import { changedLines, count, factLine, fileName, unitOf } from "./words.ts";

/** Something about to be saved looks like a key, in a place where nothing can be held back. */
export class KeyFound extends Error {}

export interface Job {
  home: string;
  /** The home folder by each of its names. */
  homes?: string[];
  machine: string;
  store: Store;
  terminal: Terminal;
  today: string;
  now: string;
  /** Only look. */
  dry: boolean;
  /** Take the suggested answers without asking. */
  yes: boolean;
  /** Let the user's own AI read, where that helps. */
  ai: boolean;
  env: NodeJS.ProcessEnv;
  desktop: Desktop;
}

/** What was collected, and what would come of it with the answers so far. */
export interface Gathered {
  /** What the store holds now, once two computers' versions are settled. */
  now: Contents;
  /** Lines to say before the list. */
  notes: string[];
  leftOut: LeftOut[];
  /** Questions without a good suggestion. They come first, one by one. */
  questions: Question[];
  /** Whether there's anything to decide. */
  open: boolean;
  /** Made afresh each time, so that an answer can be changed. `settled` holds the answers to the questions, in their order. */
  draft(settled: string[], answers: Answers): Promise<{ decisions: Decision[]; contents: Contents; agreed: Agreed; saved: { setup: number; facts: number; changed: number } }>;
  /** Saves a draft, if it differs from what's there. Returns whether it did. */
  save(contents: Contents, agreed: Agreed): Promise<boolean>;
}

/** Collects from Claude Code and compares it with the store. Changes nothing. Null: two versions wait for a choice. */
export async function gather(job: Job): Promise<Gathered | null> {
  const { home, machine, store, terminal, today, dry } = job;
  const exists = (path: string) => stat(join(home, path)).then(() => true, () => false);
  if (!(await exists(".claude")) && !(await exists(".claude.json"))) throw new UserError("failed", "There's no Claude Code setup here: ~/.claude doesn't exist. Nothing was changed.");
  const last = await readState(machine);
  const before = await store.read();
  const setup = await collectClaudeCode(home, await readWritten(machine));
  const memory = await collectMemory(home, today);
  const allowed = new Set<string>();
  const heldBack = (await holdBack(setup, home, allowed)) || memory.leftOut.some((l) => l.reason.includes(NOT_A_KEY));
  await checkNames(setup, memory);

  const settled = await settleStore(before, terminal, dry || job.yes);
  if (settled.questions > 0 && job.yes && !dry) return null;
  const make = () => compare(setup, memory, settled.contents, last, today);
  const found = await make();
  const changes = found.groups.reduce((n, group) => n + group.items.length, 0) + found.removed.length + found.questions.length;
  const open = changes > 0 || settled.questions > 0;
  // A question about a fact that changes too shows it as it will be.
  for (const { decision, apply } of decisionsOf(found)) apply({ key: decision.suggested });
  const notes: string[] = [];
  if (!open && heldBack) notes.push("Claude Code: nothing to save. Some of it was held back, see below.");
  else if (!open && differs({ ...settled.contents, ...found.draft().next }, settled.contents)) notes.push("Claude Code: the same memory, in another order or under another name.");
  else if (!open) notes.push("Claude Code: nothing has changed since the last push.");
  else if (changes > 0) notes.push(last ? `Claude Code: ${count(changes, "change")} since the last push.` : `Claude Code: ${count(changes, "thing")} found.`);
  notes.push(...found.notes);

  return {
    now: settled.contents, notes, open, questions: found.questions,
    leftOut: [...setup.leftOut, ...memory.leftOut],
    async draft(settledNow, answers) {
      const fresh = await make();
      const decisions = decisionsOf(fresh);
      const saved = { setup: 0, facts: 0, changed: 0 };
      for (const { decision, apply } of decisions) {
        const answer = answerOf(answers, decision);
        apply(answer);
        if (!["y", "w", "t"].includes(answer.key)) continue;
        if (decision.group.startsWith("Changed")) saved.changed++;
        else if (decision.group.endsWith("memory")) saved.facts++;
        else saved.setup++;
      }
      fresh.questions.forEach((question, n) => question.answer(settledNow[n] ?? question.choices.at(-1)?.key ?? ""));
      const { next, agreed } = fresh.draft();
      await checkAll(next, before, allowed);
      // Codex gets exactly what the store holds, also when what's new isn't worth a save.
      const contents = { ...settled.contents, ...next };
      if (!differs(contents, settled.contents)) contents.facts = settled.contents.facts;
      return { decisions: decisions.map(({ decision }) => decision), contents, agreed, saved };
    },
    async save(contents, agreed) {
      const writes = settled.questions > 0 || differs(contents, settled.contents);
      if (writes) {
        const { factClashes: _, ...rest } = contents;
        await store.write(rest, before.version);
      }
      await writeState(machine, agreed);
      return writes;
    },
  };
}

const LATER = { key: "s", label: "skip for now" };

/** What was found, as lines of the one list. */
function decisionsOf(found: Comparison): { decision: Decision; apply(answer: Answer): void }[] {
  const items = found.groups.flatMap(({ title, items }) => items.map((item, n) => ({
    decision: {
      id: `${title} ${n}`, group: title, name: item.name, lines: item.lines, question: `Save ${item.name}?`, suggested: "y",
      choices: [{ key: "y", label: "yes" }, ...(item.reword ? [{ key: "t", label: "yes, in my own words" }] : []), ...(item.elsewhere ? [{ key: "w", label: item.elsewhere.label }] : []), ...(item.reject ? [{ key: "r", label: "no, and never ask again" }] : []), LATER],
      all: { question: `${title}: save all (${items.length})?`, choices: [{ key: "a", label: "save all" }, { key: "c", label: "choose one by one" }, LATER] },
    },
    apply({ key, words }: Answer) {
      if (key === "y") item.take();
      if (key === "t") item.reword?.(words ?? "");
      if (key === "w") item.elsewhere?.take();
      if (key === "r") item.reject?.();
    },
  })));
  const choices = [{ key: "e", label: "remove from the store too, so other AIs lose it at the next pull" }, { key: "s", label: "ask me next time" }, { key: "k", label: "keep in the store" }];
  const removed = found.removed.map((item, n) => ({
    decision: {
      id: `removed ${n}`, group: "Removed on this computer, still in your store", name: item.name, lines: [], question: `${item.name}?`, suggested: "k", choices,
      all: { question: "Removed on this computer: what about your store?", choices: [...choices.slice(0, 1), { key: "c", label: "choose one by one" }, ...choices.slice(1)] },
    },
    apply({ key }: Answer) {
      if (key === "e") item.everywhere();
      if (key === "k") item.onlyHere();
    },
  }));
  return [...items, ...removed];
}

/** Whether the store would hold something else. A new place where the same fact stands isn't worth a save of its own, but one it left is. */
function differs(next: Pick<Contents, "setup" | "keys" | "facts" | "fixes">, now: Contents): boolean {
  const facts = (list: Fact[]) => JSON.stringify([...list].sort((a, b) => (a.id < b.id ? -1 : 1)).map(({ sources: _, ...fact }) => Object.entries(fact).sort(([a], [b]) => (a < b ? -1 : 1))));
  const files = (map: Contents["setup"]) => [...map].map(([path, entry]) => `${path} ${entry.executable} ${Buffer.from(entry.bytes).toString("base64")}`).sort().join("\n");
  const places = new Map(next.facts.map(({ id, sources }) => [id, new Set(sources.map(({ ai, ref }) => `${ai} ${ref}`))]));
  const hasMoved = now.facts.some(({ id, status, sources }) => status === "active" && sources.some(({ ai, ref }) => places.get(id)?.has(`${ai} ${ref}`) === false));
  return hasMoved || files(next.setup) !== files(now.setup) || facts(next.facts) !== facts(now.facts) || JSON.stringify(next.keys) !== JSON.stringify(now.keys) || JSON.stringify(next.fixes ?? []) !== JSON.stringify(now.fixes ?? []);
}

/** Takes out every file that looks like it holds a key, and a skill as a whole. It's reported, and not taken for removed. */
async function holdBack(setup: Setup, home: string, allowed: Set<string>): Promise<boolean> {
  const held = new Set<string>();
  for (const [path, entry] of setup.files) {
    const text = textToScan(entry.bytes);
    if ((await keyLine(text)) === null) continue;
    const place = path.startsWith("skills/") ? `${unitOf(path)}: ${path.split("/").slice(2).join("/")}` : unitOf(path);
    // The collected copy has a header of its own, so the line is looked up in the user's file.
    const from = path === "rules/CLAUDE.md" ? "CLAUDE.md" : path.replace(/^subagents\//, "agents/");
    const own = textToScan(await readFile(join(home, ".claude", from)).catch(() => new Uint8Array()));
    const line = await keyLine(own);
    // The converter drops comments at the top of a file, so the user's mark can be missing in the collected copy.
    if (line === null && own.includes(NOT_A_KEY) && !(await holdsShape(text))) {
      allowed.add(path);
      continue;
    }
    const what = path.startsWith("skills/") ? "the skill was" : "it was";
    setup.leftOut.push({ item: line === null ? `${place}, or a file it pulls in` : `${place}, line ${line}`, reason: `This looks like it holds a key, so ${what} held back. Move the key to an environment variable, then push again. If it isn't a key, add ${NOT_A_KEY} to that line.` });
    held.add(path.startsWith("skills/") ? `${path.split("/").slice(0, 2).join("/")}/` : path);
  }
  for (const path of [...setup.files.keys()]) if ([...held].some((h) => h === path || (h.endsWith("/") && path.startsWith(h)))) setup.files.delete(path);
  if (held.size > 0) setup.unread = [...(setup.unread ?? []), ...held];
  return held.size > 0;
}

const stop = (what: string) => new KeyFound(`${what} looks like it holds a key, so Hermitcrab stopped. Nothing was saved. Change that, then run this again.`);

/** Whether a text holds a key of a kind that's known by its shape. */
const holdsShape = async (text: string) => holdsKnownKey(text) || (await scanForKeys(text)).length > 0;

/** Names go into the store as they are, so a key in one can't be held back. Only well-known shapes count: a project may have any name. */
async function checkNames(setup: Setup, memory: Memory): Promise<void> {
  for (const path of setup.files.keys()) if (await holdsShape(path)) throw stop(`The name of a ${unitOf(path).split(" ")[0]?.replace(/s$/, "")} file`);
  for (const key of setup.keys) if (await holdsShape(`${key.name}\n${key.usedBy}`)) throw stop("The name of a server or of one of its variables");
  for (const ref of new Set(memory.found.map(({ source }) => source.ref.replace(/#\d+$/, "")))) if (await holdsShape(ref)) throw stop("The name of a memory file, or of its project's folder in ~/.claude/projects,");
}

/** Looks once more at everything that's new, right before it's saved. */
async function checkAll(next: Pick<Contents, "setup" | "facts">, before: Contents, allowed: Set<string>): Promise<void> {
  const old = new Map(before.facts.map((fact) => [fact.id, factText(fact)]));
  for (const [path, entry] of next.setup) if (!allowed.has(path) && !sameEntry(before.setup.get(path), entry) && (await keyLine(textToScan(entry.bytes))) !== null) throw stop(fileName(path));
  for (const fact of next.facts) if (old.get(fact.id) !== factText(fact) && (await noteWithKey(factText(fact)))) throw stop("Something in memory");
}

/** Two computers may have saved at the same time. The user picks, before anything else is compared. */
async function settleStore(before: Contents, terminal: Terminal, dry: boolean): Promise<{ contents: Contents; questions: number }> {
  const setup = splitServers(before.setup);
  const facts = new Map(before.facts.map((fact) => [fact.id, fact]));
  const choices = (n: number) => Array.from({ length: n }, (_, i) => ({ key: String(i + 1), label: `version ${i + 1}` })).reverse();
  const questions: Question[] = [
    ...before.clashes.map(({ path, versions }): Question => ({
      show: () => versions.flatMap((entry, i) => [`Version ${i + 1} of ${fileName(path)}:`, ...(entry ? changedLines(null, entry) : ["(removed)"]).map((line) => `  ${line}`)]),
      text: `${fileName(path)}: Two computers changed it at the same time. Which version stays?`,
      choices: choices(versions.length),
      answer: (key) => {
        const entry = versions[Number(key) - 1];
        if (entry) setup.set(path, entry);
        else setup.delete(path);
      },
    })),
    ...(before.factClashes ?? []).map((versions): Question => ({
      show: () => versions.map((fact, i) => `Version ${i + 1}: ${factLine(fact)}${fact.status === "active" ? "" : " (taken out)"}`),
      text: "Two computers changed this fact at the same time. Which version stays?",
      choices: choices(versions.length),
      answer: (key) => {
        const fact = versions[Number(key) - 1];
        if (fact) facts.set(fact.id, fact);
      },
    })),
  ];
  for (const question of questions) {
    terminal.say(`\n${question.show().join("\n")}`);
    if (!dry) question.answer(await terminal.ask(question.text, question.choices));
  }
  const { factClashes: _, ...rest } = before;
  return { contents: { ...rest, setup: joinServers(setup), facts: [...facts.values()], clashes: [] }, questions: questions.length };
}
