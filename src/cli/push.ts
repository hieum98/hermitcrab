import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { collectClaudeCode } from "../connectors/claude-code/collect.ts";
import { collectMemory, type Memory } from "../connectors/claude-code/memory.ts";
import { readWritten } from "../apply/apply.ts";
import { say as factText } from "../core/match.ts";
import { sameEntry } from "../core/merge.ts";
import { joinServers, splitServers } from "../core/servers.ts";
import { UserError, type Contents, type Fact, type Setup, type Store } from "../core/types.ts";
import { holdsKnownKey, NOT_A_KEY, textToScan } from "../guard/keys.ts";
import { keyLine, noteWithKey, scanForKeys } from "../guard/scanner.ts";
import { readState, writeState } from "../machine/state.ts";
import { compare, type Comparison, type Question } from "./compare.ts";
import type { Terminal } from "./run.ts";
import { changedLines, count, factLine, fileName, reasons, unitOf } from "./words.ts";

/** Something about to be saved looks like a key, in a place where nothing can be held back. */
export class KeyFound extends Error {}

export interface Job {
  home: string;
  machine: string;
  store: Store;
  terminal: Terminal;
  today: string;
  /** Only look. */
  dry: boolean;
}

export interface Pushed {
  /** Whether there was anything to decide. */
  open: boolean;
  /** What the store holds now, or would hold if the user took everything. */
  contents: Contents;
}

/** Collects from Claude Code, shows what's new, changed and removed, and saves what the user takes. */
export async function push(job: Job): Promise<Pushed> {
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

  const settled = await settleStore(before, terminal, dry);
  const found = await compare(setup, memory, settled.contents, last, today);
  const changes = found.groups.reduce((n, group) => n + group.items.length, 0) + found.removed.length + found.questions.length;
  const open = changes > 0 || settled.questions > 0;

  if (!open && heldBack) terminal.say("Claude Code: nothing to save. Some of it was held back, see below.");
  else if (!open) terminal.say("Claude Code: nothing has changed since the last push.");
  else if (changes > 0) terminal.say(last ? `Claude Code: ${count(changes, "change")} since the last push.` : `Claude Code: ${count(changes, "thing")} found.`);
  if (dry) showAll(found, terminal);
  else await askAll(found, terminal);
  for (const note of found.notes) terminal.say(note);
  const leftOut = reasons([...setup.leftOut, ...memory.leftOut]);
  if (leftOut.length > 0) terminal.say(["\nNot moved:", ...leftOut].join("\n"));

  if (dry) takeAll(found);
  const { next, agreed } = found.draft();
  if (dry) return { open, contents: { ...settled.contents, ...next } };

  let contents: Contents = settled.contents;
  if (settled.questions > 0 || differs(next, settled.contents)) {
    await checkAll(next, before, allowed);
    contents = { setup: next.setup, keys: next.keys, facts: next.facts, clashes: [], version: await store.write(next, before.version) };
    terminal.say("\nSaved to your store on this computer.");
  } else if (open) terminal.say("\nNothing was saved.");
  await writeState(machine, agreed);
  return { open, contents };
}

/** Whether the store would hold something else. New places where the same fact stands aren't worth a save of their own. */
function differs(next: Pick<Contents, "setup" | "keys" | "facts">, now: Contents): boolean {
  const facts = (list: Fact[]) => JSON.stringify([...list].sort((a, b) => (a.id < b.id ? -1 : 1)).map(({ sources: _, ...fact }) => Object.entries(fact).sort(([a], [b]) => (a < b ? -1 : 1))));
  const files = (map: Contents["setup"]) => [...map].map(([path, entry]) => `${path} ${entry.executable} ${Buffer.from(entry.bytes).toString("base64")}`).sort().join("\n");
  return files(next.setup) !== files(now.setup) || facts(next.facts) !== facts(now.facts) || JSON.stringify(next.keys) !== JSON.stringify(now.keys);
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

const listed = (items: { name: string; lines?: string[] }[]) => items.flatMap((item) => [`  ${item.name}`, ...(item.lines ?? []).map((line) => `      ${line}`)]);

function showAll(found: Comparison, terminal: Terminal): void {
  for (const group of found.groups) terminal.say(`\n${group.title}:\n${listed(group.items).join("\n")}`);
  if (found.removed.length > 0) terminal.say(`\nRemoved on this computer, still in your store:\n${listed(found.removed).join("\n")}`);
  for (const question of found.questions) terminal.say(`\nFor you to decide:\n${question.show().map((line) => `  ${line}`).join("\n")}`);
}

/** For a look ahead: everything new and changed taken, everything else left as it is. */
const takeAll = (found: Comparison) => found.groups.forEach((group) => group.items.forEach((item) => item.take()));

async function askAll(found: Comparison, terminal: Terminal): Promise<void> {
  for (const { title, items } of found.groups) {
    terminal.say(`\n${title}:\n${listed(items).join("\n")}`);
    const all = await terminal.ask(`${title}: save all (${items.length})?`, [{ key: "a", label: "save all" }, { key: "c", label: "choose one by one" }, { key: "s", label: "skip for now" }]);
    for (const item of all === "s" ? [] : items) {
      const key = all === "a" ? "y" : await terminal.ask(`Save ${item.name}?`, [{ key: "y", label: "yes" }, ...(item.elsewhere ? [{ key: "w", label: item.elsewhere.label }] : []), ...(item.reject ? [{ key: "r", label: "no, and never ask again" }] : []), { key: "s", label: "skip for now" }]);
      if (key === "y") item.take();
      if (key === "w") item.elsewhere?.take();
      if (key === "r") item.reject?.();
    }
  }
  const { removed } = found;
  if (removed.length > 0) {
    terminal.say(`\nRemoved on this computer, still in your store:\n${listed(removed).join("\n")}`);
    const choices = [{ key: "e", label: "remove from the store too, so other AIs lose it at the next pull" }, { key: "s", label: "ask me next time" }, { key: "k", label: "keep in the store" }];
    const all = await terminal.ask("Removed on this computer: what about your store?", [choices[0], { key: "c", label: "choose one by one" }, ...choices.slice(1)].filter((c) => c !== undefined));
    for (const item of removed) {
      const key = all === "c" ? await terminal.ask(`${item.name}?`, choices) : all;
      if (key === "e") item.everywhere();
      if (key === "k") item.onlyHere();
    }
  }
  for (const question of found.questions) {
    terminal.say(`\n${question.show().join("\n")}`);
    question.answer(await terminal.ask(question.text, question.choices));
  }
}
