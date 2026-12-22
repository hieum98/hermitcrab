import { createHash, randomUUID } from "node:crypto";
import type { Memory } from "../connectors/claude-code/memory.ts";
import { matchFacts, say, tidy } from "../core/match.ts";
import { isUnread, mergeSetup, sameEntry, type Files, type Merged } from "../core/merge.ts";
import type { Contents, Fact, Found, KeyRef, Setup } from "../core/types.ts";
import { combineText } from "../machine/combine.ts";
import type { Agreed, Seen } from "../machine/state.ts";
import type { Choice } from "./run.ts";
import { isServer, isWhole, joinServers, splitServers } from "./servers.ts";
import { changedLines, count, describe, factLine, fileName, oneLine, twoVersions, unitOf } from "./words.ts";

/** Something the user can take, or not. Until then nothing happens. */
export interface Item {
  name: string;
  lines: string[];
  take(): void;
  /** Never show it again. */
  reject?: () => void;
  /** Take it, but let it count elsewhere: for every project, or only for the one it came from. */
  elsewhere?: { label: string; take(): void };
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

const print = (fact: Pick<Fact, "text" | "under">) => createHash("sha256").update(tidy(say(fact))).digest("hex").slice(0, 16);
const fileOf = (ref: string) => ref.replace(/#[^#]*$/, "");
const NEWER = " (your store has a newer version)";
const LATER: Choice = { key: "s", label: "ask me next time" };

/** Compares what was just collected with the store and with what this computer last agreed on. Changes nothing. */
export async function compare(here: Setup, memory: Memory, store: Contents, last: Agreed | null, today: string): Promise<Comparison> {
  const setup = await compareSetup({ ...here, files: splitServers(here.files) }, { ...store, setup: splitServers(store.setup) }, last && { ...last, files: splitServers(last.files) });
  const facts = compareFacts(memory, store, last, today);
  return {
    groups: [...setup.groups, ...facts.groups].filter((group) => group.items.length > 0),
    removed: [...setup.removed, ...facts.removed],
    questions: [...setup.questions, ...facts.questions],
    notes: setup.notes,
    draft: () => ({
      next: { setup: new Map([...joinServers(setup.next)].sort(([a], [b]) => (a < b ? -1 : 1))), keys: keysFor(setup.next, [...here.keys, ...store.keys]), facts: [...facts.next.values()] },
      agreed: { files: joinServers(setup.agreed), facts: facts.agreed },
    }),
  };
}

/** The key names that the servers still use. */
function keysFor(files: Files, keys: KeyRef[]): KeyRef[] {
  const used = keys.filter((key) => new TextDecoder().decode(files.get(`servers/${key.usedBy}`)?.bytes).includes(`\${${key.name}}`));
  return [...new Map(used.map((key) => [`${key.name}\n${key.usedBy}`, key])).values()].sort((a, b) => (`${a.name} ${a.usedBy}` < `${b.name} ${b.usedBy}` ? -1 : 1));
}

async function compareSetup(here: Setup, store: Contents, last: Agreed | null) {
  const next: Files = new Map(store.setup);
  const agreed: Files = new Map();
  const merged = (await mergeSetup(last?.files ?? null, here.files, store.setup, combineText, here.unread)).map((item): Merged =>
    item.kind === "combined" && isServer(item.path) && item.result && !isWhole(item.result.bytes) ? { ...item, kind: "clash", result: item.store, ask: true } : item);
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
  const removed = new Map<string, { item: Merged; isNewer: boolean }[]>();
  const questions: Question[] = [];
  const notes: string[] = [];
  for (const item of merged) {
    if (item.kind === "new" || item.kind === "changed" || item.kind === "combined") units.set(unitOf(item.path), [...(units.get(unitOf(item.path)) ?? []), item]);
    else if (item.kind === "removed-here") {
      // Files of one removed skill are one question.
      const isWhole = ![...here.files.keys()].some((path) => unitOf(path) === unitOf(item.path));
      const name = isWhole ? unitOf(item.path) : fileName(item.path);
      removed.set(name, [...(removed.get(name) ?? []), { item, isNewer: !sameEntry(last?.files.get(item.path), item.store) }]);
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
  const isNew = (unit: string) => ![...store.setup.keys()].some((path) => unitOf(path) === unit);
  const toItem = ([unit, parts]: [string, Merged[]]): Item => ({
    name: isNew(unit) && parts.length > 1 ? `${unit} (${count(parts.length, "file")})` : unit,
    lines: isNew(unit) ? [] : parts.flatMap(describe),
    take: () => parts.forEach((part) => put(part, part.result)),
  });
  // New servers are one item: a first run would otherwise ask about each.
  const newServers = [...units].filter(([unit, parts]) => isNew(unit) && parts.every((part) => isServer(part.path)));
  const all = [...units].filter((entry) => !newServers.includes(entry));
  const serverItem: Item[] = newServers.length === 0 ? [] : [{ name: `servers: ${newServers.map(([unit]) => unit.slice("server ".length)).join(", ")}`, lines: [], take: () => newServers.forEach(([, parts]) => parts.forEach((part) => put(part, part.result))) }];
  return {
    next, agreed, questions, notes,
    removed: [...removed].map(([name, parts]): Removed => ({
      name: `${name}${parts.some((part) => part.isNewer) ? NEWER : ""}`,
      everywhere: () => parts.forEach(({ item }) => put(item, null)),
      onlyHere: () => parts.forEach(({ item }) => put(item, item.store)),
    })),
    groups: [
      { title: "New in your setup", items: [...all.filter(([unit]) => isNew(unit)).map(toItem), ...serverItem] },
      { title: "Changed in your setup", items: all.filter(([unit]) => !isNew(unit)).map(toItem) },
    ] satisfies Group[],
  };
}

function compareFacts(memory: Memory, store: Contents, last: Agreed | null, today: string) {
  const next = new Map(store.facts.map((fact) => [fact.id, fact]));
  const agreed = new Map<string, Seen>([...(last?.facts ?? [])].filter(([id]) => next.has(id)));

  // The user may have said that a fact counts elsewhere than the file it stands in suggests. That holds.
  const moved = new Map([...agreed].flatMap(([id, seen]) => [[`${seen.ref}\n${seen.print}`, next.get(id) as Fact], [seen.print, next.get(id) as Fact]]));
  let found = memory.found.map((item) => {
    const own = moved.get(`${item.source.ref}\n${print(item)}`) ?? moved.get(print(item));
    const taken = own && store.facts.some((fact) => fact !== own && fact.status === "active" && fact.scope === item.scope && print(fact) === print(item));
    return own && own.scope !== item.scope && !taken ? { ...item, scope: own.scope } : item;
  });

  // Texts that stand here as they did at the last push, while the store moved on: the store's version counts.
  const settled = new Set<string>();
  for (const [id, seen] of agreed) {
    const fact = next.get(id) as Fact;
    if (print(fact) === seen.print && fact.status === "active") continue;
    const old = found.filter((item) => print(item) === seen.print && (item.scope === fact.scope || fact.scope === "all"));
    if (old.length > 0) settled.add(id);
    found = found.filter((item) => !old.includes(item));
  }
  // A text the user replaced with another one doesn't come back while that other one is here.
  const here = new Set(found.map(print));
  for (const fact of store.facts) {
    if (fact.status !== "retired" || !store.facts.some((other) => other.replaces.includes(fact.id) && here.has(print(other)))) continue;
    found = found.filter((item) => print(item) !== print(fact));
  }

  // Where a fact stands now is this computer's own knowledge, so it goes before what the store remembers.
  const facts = store.facts.filter((fact) => !settled.has(fact.id)).map((fact) => {
    const seen = agreed.get(fact.id);
    const place = seen && fact.sources.every((s) => s.ref !== seen.ref) ? [{ ai: "claude-code", ref: seen.ref, date: today }] : [];
    return { ...fact, sources: [...place, ...fact.sources] };
  });
  const mine = new Map(facts.filter((fact) => agreed.has(fact.id)).flatMap((fact) => fact.sources.map((source) => [source, agreed.get(fact.id)?.ref])));
  // Only the place where it stood last decides whether it's gone. Older ones may belong to files that were renamed.
  const wasRead = (source: Fact["sources"][0]) => mine.has(source) && memory.wasRead({ ...source, ref: mine.get(source) ?? source.ref });
  const matched = matchFacts(found, facts, wasRead);
  const saved = (fact: Fact) => next.get(fact.id) as Fact;

  const sourcesWith = (fact: Fact, item: Found) => {
    if (fact.sources.some((s) => s.ai === item.source.ai && s.ref === item.source.ref)) return fact.sources;
    return [...fact.sources.filter((s) => s.ai !== item.source.ai || fileOf(s.ref) !== fileOf(item.source.ref)), item.source];
  };
  const see = (id: string, item: Found) => agreed.set(id, { print: print(item), ref: item.source.ref });
  const add = (item: Found, status: Fact["status"], more: Partial<Fact> = {}) => {
    const { source, project: _, ...rest } = item;
    const fact: Fact = { id: randomUUID(), ...rest, home: "personal", status, sources: [source], approved: status === "active" ? today : null, updated: today, replaces: [], ...more };
    next.set(fact.id, fact);
    if (status === "active") see(fact.id, item);
  };
  const update = (fact: Fact, item: Found) => {
    const { under: _, ...rest } = saved(fact);
    next.set(fact.id, { ...rest, text: item.text, ...(item.under && { under: item.under }), kind: item.kind, sources: sourcesWith(saved(fact), item), approved: today, updated: today });
    see(fact.id, item);
  };

  for (const { fact, found: item } of matched.same) {
    next.set(fact.id, { ...saved(fact), sources: sourcesWith(saved(fact), item) });
    see(fact.id, item);
  }
  const isHere = new Set(matched.same.map(({ fact }) => fact.id));
  const question = (fact: Fact, item: Found): Question => {
    const [before, after] = twoVersions(fact, item);
    // The answer settles the saved one too. It isn't "removed here" later, just because its old text is gone.
    const settle = () => !isHere.has(fact.id) && agreed.delete(fact.id);
    return {
      lines: [`Saved already: ${before}`, `Just found:    ${after}`],
      text: "These two are close. What should stay?",
      choices: [{ key: "b", label: "both" }, { key: "n", label: "only the one just found" }, { key: "o", label: "only the saved one" }, LATER],
      answer: (key) => {
        if (key === "b") add(item, "active");
        if (key === "n") {
          next.set(fact.id, { ...saved(fact), status: "retired", updated: today });
          agreed.delete(fact.id);
          add(item, "active", { replaces: [fact.id] });
        }
        if (key === "o") add(item, "rejected");
        if (key === "b" || key === "o") settle();
      },
    };
  };
  // Changed here and in the store: that's for the user, too.
  const bothChanged = matched.updates.filter(({ fact }) => print(fact) !== agreed.get(fact.id)?.print);
  const updates = matched.updates.filter((u) => !bothChanged.includes(u));
  const asked = new Set([...bothChanged, ...matched.pairs].map(({ fact }) => fact.id));

  const elsewhere = (item: Found): Item["elsewhere"] => {
    if (item.scope !== "all") return { label: "yes, and for every project", take: () => add(item, "active", { scope: "all" }) };
    return item.project ? { label: `yes, but only for the project ${oneLine(item.project)}`, take: () => add(item, "active", { scope: `project:${item.project}` }) } : undefined;
  };
  const order = (item: Found) => `${item.scope} ${item.kind}`;
  return {
    next, agreed,
    groups: [
      { title: "New in memory", items: [...matched.fresh].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0)).map((item) => ({ name: factLine(item), lines: [], take: () => add(item, "active"), reject: () => add(item, "rejected"), elsewhere: elsewhere(item) })) },
      { title: "Changed in memory", items: updates.map(({ fact, found: item }) => {
        const [before, after] = twoVersions(fact, item);
        return { name: after, lines: [`was: ${before}`], take: () => update(fact, item) };
      }) },
    ] satisfies Group[],
    // A fact that's part of a question is settled there.
    removed: matched.gone.filter((fact) => !asked.has(fact.id)).map((fact): Removed => ({
      name: `${factLine(fact)}${print(fact) === agreed.get(fact.id)?.print ? "" : NEWER}`,
      everywhere: () => {
        next.set(fact.id, { ...saved(fact), status: "retired", updated: today });
        agreed.delete(fact.id);
      },
      onlyHere: () => void agreed.delete(fact.id),
    })),
    questions: [...bothChanged, ...matched.pairs].map(({ fact, found: item }) => question(fact, item)),
  };
}
