import { createHash, randomUUID } from "node:crypto";
import type { Memory } from "../connectors/claude-code/memory.ts";
import { matchFacts, say, tidy } from "../core/match.ts";
import { isUnread, mergeSetup, sameEntry, type Files, type Merged } from "../core/merge.ts";
import type { Contents, Fact, Found, KeyRef, Setup } from "../core/types.ts";
import { combineText } from "../machine/combine.ts";
import type { Agreed } from "../machine/state.ts";
import type { Choice } from "./run.ts";
import { changedLines, count, describe, factLine, fileName, serverNames, unitOf } from "./words.ts";

/** Something the user can take, or not. Until then nothing happens. */
export interface Item {
  name: string;
  lines: string[];
  take(): void;
  /** Never show it again. */
  reject?: () => void;
}
export interface Group {
  title: string;
  items: Item[];
}
/** Something that's gone on this computer. */
export interface Removed {
  name: string;
  /** Out of the store too. */
  everywhere(): void;
  /** It stays in the store, and isn't asked again. */
  onlyHere(): void;
}
/** Something only the user can settle. The last choice changes nothing. */
export interface Question {
  lines: string[];
  text: string;
  choices: Choice[];
  answer(key: string): void;
}

export interface Comparison {
  groups: Group[];
  removed: Removed[];
  questions: Question[];
  notes: string[];
  /** What would be saved and remembered, after the answers so far. */
  draft(): { next: Pick<Contents, "setup" | "keys" | "facts">; agreed: Agreed };
}

const print = (fact: Pick<Fact, "text" | "under" | "scope">) => createHash("sha256").update(`${fact.scope}\n${tidy(say(fact))}`).digest("hex").slice(0, 16);
const fileOf = (ref: string) => ref.replace(/#[^#]*$/, "");
const LATER: Choice = { key: "s", label: "ask me next time" };

/** Compares what was just collected with the store and with what this computer last agreed on. Changes nothing. */
export async function compare(here: Setup, memory: Memory, store: Contents, last: Agreed | null, today: string): Promise<Comparison> {
  const setup = await compareSetup(here, store, last);
  const facts = compareFacts(memory, store, last, today);
  return {
    groups: [...setup.groups, ...facts.groups].filter((group) => group.items.length > 0),
    removed: [...setup.removed, ...facts.removed],
    questions: [...setup.questions, ...facts.questions],
    notes: setup.notes,
    draft: () => ({
      next: { setup: new Map([...setup.next].sort(([a], [b]) => (a < b ? -1 : 1))), keys: keysFor(setup.next, [...here.keys, ...store.keys]), facts: [...facts.next.values()] },
      agreed: { files: setup.agreed, facts: facts.agreed },
    }),
  };
}

/** The key names that the servers still use. */
function keysFor(files: Files, keys: KeyRef[]): KeyRef[] {
  const text = new TextDecoder().decode(files.get("mcp.jsonc")?.bytes);
  const servers = serverNames(files.get("mcp.jsonc"));
  const used = keys.filter((key) => text.includes(`\${${key.name}}`) && servers.includes(key.usedBy));
  return [...new Map(used.map((key) => [`${key.name}\n${key.usedBy}`, key])).values()].sort((a, b) => (`${a.name} ${a.usedBy}` < `${b.name} ${b.usedBy}` ? -1 : 1));
}

async function compareSetup(here: Setup, store: Contents, last: Agreed | null) {
  const next: Files = new Map(store.setup);
  const agreed: Files = new Map();
  const merged = await mergeSetup(last?.files ?? null, here.files, store.setup, combineText, here.unread);
  const open = new Map(merged.map((item) => [item.path, item]));
  for (const path of new Set([...here.files.keys(), ...(last?.files.keys() ?? [])])) {
    const [now, before] = [here.files.get(path), last?.files.get(path)];
    if (now && !open.has(path)) agreed.set(path, now);
    // What's open stays as it was until the user decides. What couldn't be read stays too.
    else if (before && (open.has(path) || isUnread(path, here.unread ?? []))) agreed.set(path, before);
  }

  const put = (item: Merged, entry: Merged["result"]) => {
    if (entry) next.set(item.path, entry);
    else next.delete(item.path);
    if (item.here) agreed.set(item.path, item.here);
    else agreed.delete(item.path);
  };

  const units = new Map<string, Merged[]>();
  const removed: Removed[] = [];
  const questions: Question[] = [];
  const notes: string[] = [];
  for (const item of merged) {
    if (item.kind === "new" || item.kind === "changed" || item.kind === "combined") units.set(unitOf(item.path), [...(units.get(unitOf(item.path)) ?? []), item]);
    else if (item.kind === "removed-here") {
      const before = last?.files.get(item.path);
      removed.push({ name: `${fileName(item.path)}${sameEntry(before, item.store) ? "" : " (your store has a newer version)"}`, everywhere: () => put(item, null), onlyHere: () => put(item, item.store) });
    } else if (item.kind === "removed-in-store") notes.push(`${fileName(item.path)} was removed from your store on another computer. It's still on this one.`);
    else if (item.ask) {
      questions.push({
        lines: item.store ? [`${fileName(item.path)}, your store (-) and this computer (+):`, ...changedLines(item.store, item.here).map((line) => `  ${line}`)] : [`${fileName(item.path)} changed on this computer, and was removed from your store.`],
        text: `${fileName(item.path)}: Which one stays?`,
        choices: [{ key: "h", label: "this computer's" }, { key: "t", label: item.store ? "your store's" : "removed" }, LATER],
        answer: (key) => {
          if (key === "h") put(item, item.here);
          if (key === "t") put(item, item.store);
        },
      });
    }
  }
  // Files of one removed skill are one question.
  const wholeUnits = new Map<string, Removed[]>();
  for (const [n, item] of merged.filter((m) => m.kind === "removed-here").entries()) {
    const unit = unitOf(item.path);
    const isWhole = ![...here.files.keys()].some((path) => unitOf(path) === unit);
    const name = isWhole ? unit : `${unit}\n${item.path}`;
    wholeUnits.set(name, [...(wholeUnits.get(name) ?? []), removed[n] as Removed]);
  }
  const removedUnits = [...wholeUnits].map(([name, parts]): Removed => ({
    name: name.includes("\n") ? (parts[0] as Removed).name : `${name}${parts.some((p) => p.name.endsWith(")")) ? " (your store has a newer version)" : ""}`,
    everywhere: () => parts.forEach((p) => p.everywhere()),
    onlyHere: () => parts.forEach((p) => p.onlyHere()),
  }));

  const isNew = (unit: string) => ![...store.setup.keys()].some((path) => unitOf(path) === unit);
  const toItem = ([unit, parts]: [string, Merged[]]): Item => ({
    name: isNew(unit) ? `${unit}${unit === "servers" ? `: ${serverNames(parts[0]?.here).join(", ")}` : parts.length > 1 ? ` (${count(parts.length, "file")})` : ""}` : unit,
    lines: isNew(unit) ? [] : parts.flatMap(describe),
    take: () => parts.forEach((part) => put(part, part.result)),
  });
  const all = [...units];
  return {
    next, agreed, questions, notes, removed: removedUnits,
    groups: [
      { title: "New in your setup", items: all.filter(([unit]) => isNew(unit)).map(toItem) },
      { title: "Changed in your setup", items: all.filter(([unit]) => !isNew(unit)).map(toItem) },
    ] satisfies Group[],
  };
}

function compareFacts(memory: Memory, store: Contents, last: Agreed | null, today: string) {
  const next = new Map(store.facts.map((fact) => [fact.id, fact]));
  const agreed = new Map([...(last?.facts ?? [])].filter(([id]) => next.has(id)));

  // Texts that stand here as they did at the last push, while the store moved on: the store's version counts.
  const settled = new Set<string>();
  const behind = new Set<string>();
  for (const [id, was] of agreed) {
    const fact = next.get(id) as Fact;
    if (print(fact) === was && fact.status === "active") continue;
    if (memory.found.some((item) => print(item) === was)) {
      settled.add(id);
      behind.add(was);
    }
  }
  // A text the user replaced with another one doesn't come back.
  for (const fact of store.facts) if (fact.status === "retired" && store.facts.some((other) => other.replaces.includes(fact.id))) behind.add(print(fact));

  const mine = new Set(store.facts.filter((fact) => agreed.has(fact.id)).flatMap((fact) => fact.sources));
  const matched = matchFacts(memory.found.filter((item) => !behind.has(print(item))), store.facts.filter((fact) => !settled.has(fact.id)), (source) => mine.has(source) && memory.wasRead(source));

  const sourcesWith = (fact: Fact, found: Found) => {
    if (fact.sources.some((s) => s.ai === found.source.ai && s.ref === found.source.ref)) return fact.sources;
    return [...fact.sources.filter((s) => s.ai !== found.source.ai || fileOf(s.ref) !== fileOf(found.source.ref)), found.source];
  };
  const see = (id: string, found: Found) => agreed.set(id, print(found));
  const add = (found: Found, status: Fact["status"], replaces: string[] = []) => {
    const { source, ...rest } = found;
    const fact: Fact = { id: randomUUID(), ...rest, home: "personal", status, sources: [source], approved: status === "active" ? today : null, updated: today, replaces };
    next.set(fact.id, fact);
    if (status === "active") see(fact.id, found);
  };
  const update = (fact: Fact, found: Found) => {
    const { under: _, ...rest } = fact;
    next.set(fact.id, { ...rest, text: found.text, ...(found.under && { under: found.under }), kind: found.kind, scope: found.scope, sources: sourcesWith(fact, found), approved: today, updated: today });
    see(fact.id, found);
  };

  for (const { fact, found } of matched.same) {
    next.set(fact.id, { ...fact, sources: sourcesWith(fact, found) });
    see(fact.id, found);
  }
  const question = (fact: Fact, found: Found): Question => ({
    lines: [`Saved already: ${factLine(fact)}`, `Just found:    ${factLine(found)}`],
    text: "These two are close. What should stay?",
    choices: [{ key: "b", label: "both" }, { key: "n", label: "only the one just found" }, { key: "o", label: "only the saved one" }, LATER],
    answer: (key) => {
      if (key === "b") add(found, "active");
      if (key === "n") {
        next.set(fact.id, { ...(next.get(fact.id) as Fact), status: "retired", updated: today });
        agreed.delete(fact.id);
        add(found, "active", [fact.id]);
      }
      if (key === "o") add(found, "rejected");
    },
  });
  // Changed here and in the store: that's for the user, too.
  const bothChanged = matched.updates.filter(({ fact }) => print(fact) !== agreed.get(fact.id));
  const updates = matched.updates.filter((u) => !bothChanged.includes(u));

  const byPlace = [...matched.fresh].sort((a, b) => (`${a.scope} ${a.kind}` < `${b.scope} ${b.kind}` ? -1 : `${a.scope} ${a.kind}` > `${b.scope} ${b.kind}` ? 1 : 0));
  return {
    next, agreed,
    groups: [
      { title: "New in memory", items: byPlace.map((found) => ({ name: factLine(found), lines: [], take: () => add(found, "active"), reject: () => add(found, "rejected") })) },
      { title: "Changed in memory", items: updates.map(({ fact, found }) => ({ name: factLine(found), lines: [`was: ${factLine(fact)}`], take: () => update(fact, found) })) },
    ] satisfies Group[],
    removed: matched.gone.map((fact): Removed => ({
      name: factLine(fact),
      everywhere: () => {
        next.set(fact.id, { ...fact, status: "retired", updated: today });
        agreed.delete(fact.id);
      },
      onlyHere: () => void agreed.delete(fact.id),
    })),
    questions: [...bothChanged, ...matched.pairs].map(({ fact, found }) => question(fact, found)),
  };
}
