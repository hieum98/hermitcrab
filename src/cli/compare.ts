import { createHash, randomUUID } from "node:crypto";
import type { Memory } from "../connectors/claude-code/memory.ts";
import { matchFacts, say, tidy } from "../core/match.ts";
import { isUnread, mergeSetup, sameEntry, type Files, type Merged } from "../core/merge.ts";
import { isServer, joinServers, splitServers } from "../core/servers.ts";
import type { Contents, Fact, Found, KeyRef, Setup, Source } from "../core/types.ts";
import { combineText } from "../machine/combine.ts";
import type { Agreed, Line } from "../machine/state.ts";
import type { Choice } from "./run.ts";
import { changedLines, count, describe, factLine, fileName, oneLine, twoVersions, unitOf } from "./words.ts";

/** Something the user can take, or not. Until then nothing happens. */
export interface Item {
  name: string;
  lines: string[];
  take(): void;
  /** Take it, but in the user's own words. */
  reword?: (text: string) => void;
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
  /** What to show. Called right before the question, since earlier answers can change it. */
  show(): string[];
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

/** A new fact keeps its id while the user goes through the list, so that answers about it still find it. */
const ids = new WeakMap<Found, string>();
const idFor = (item: Found): string => {
  const id = ids.get(item) ?? randomUUID();
  ids.set(item, id);
  return id;
};

const print = (fact: Pick<Fact, "text" | "under">) => createHash("sha256").update(tidy(say(fact))).digest("hex").slice(0, 16);
const fileOf = (ref: string) => ref.replace(/#[^#]*$/, "");
const NEWER = " (your store has a newer version)";
const LATER: Choice = { key: "s", label: "ask me next time" };

const isSame = (a: string[], b: string[]) => new Set([...a, ...b]).size === new Set(a).size && new Set(a).size === new Set(b).size;

/** The places of a fact, once its lines stand at `now` and no longer where they stood `before`. The first place gives a fact its order. */
function standAt(sources: Source[], now: Source[], before: string[] = []): Source[] {
  const [first] = now;
  if (!first) return sources;
  const isHere = ({ ai, ref }: Source) => ai === first.ai && now.some((source) => source.ref === ref);
  const isLeft = (source: Source) => source.ai === first.ai && !isHere(source) && (before.includes(source.ref) || now.some(({ ref }) => fileOf(ref) === fileOf(source.ref)));
  const at = sources.findIndex(isLeft);
  const rest = sources.filter((source) => !isLeft(source));
  return rest.some(isHere) ? rest : rest.toSpliced(at < 0 ? rest.length : at, 0, first);
}

/** Compares what was just collected with the store and with what this computer last agreed on. Changes nothing. */
export async function compare(here: Setup, memory: Memory, store: Contents, last: Agreed | null, today: string): Promise<Comparison> {
  // A servers file that couldn't be read says nothing about any server.
  const unread = [...(here.unread ?? []), ...(here.unread?.includes("mcp.jsonc") ? ["servers/"] : [])];
  const setup = await compareSetup({ ...here, unread, files: splitServers(here.files) }, { ...store, setup: splitServers(store.setup) }, last && { ...last, files: splitServers(last.files) });
  const facts = compareFacts(memory, store, last, today);
  return {
    groups: [...setup.groups, ...facts.groups].filter((group) => group.items.length > 0),
    removed: [...setup.removed, ...facts.removed],
    questions: [...setup.questions, ...facts.questions],
    notes: setup.notes,
    draft: () => ({
      next: { setup: new Map([...joinServers(setup.next)].sort(([a], [b]) => (a < b ? -1 : 1))), keys: keysFor(setup.next, [...here.keys, ...store.keys]), facts: [...facts.next.values()] },
      agreed: { files: joinServers(setup.agreed), lines: facts.lines() },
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
    } else if (item.kind === "removed-in-store") notes.push(`${fileName(item.path)} isn't in your store any more. It's still on this computer.`);
    else if (item.ask) {
      questions.push({
        show: () => item.store ? [`${fileName(item.path)}, your store (-) and this computer (+):`, ...changedLines(item.store, item.here).map((line) => `  ${line}`)] : [`${fileName(item.path)} changed on this computer, and was removed from your store.`],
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
  const all = [...units].filter(([unit]) => !newServers.some(([server]) => server === unit));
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

/**
 * Memory is compared line by line. Each line that stood here at the last push carries what the user decided about it then,
 * so an unchanged line never asks again, whatever happened to its fact in the store since. Only lines that are new or
 * changed, and facts whose lines are all gone, are for the user.
 */
function compareFacts(memory: Memory, store: Contents, last: Agreed | null, today: string) {
  const next = new Map(store.facts.map((fact) => [fact.id, fact]));
  const old = (last?.lines ?? []).filter((line) => line.fact === null || next.has(line.fact));
  const project = (ref: string) => ref.split("/")[1] ?? "";
  const keyOf = (item: Pick<Found, "text" | "under" | "scope">) => `${item.scope}\n${print(item)}`;

  // Which line of last time a line is: the same text in the same file, else in the same project, else anywhere for what counts everywhere.
  const stood = new Set<Line>();
  const known = new Map<Found, Line>();
  for (const item of memory.found) {
    const alike = old.filter((line) => line.print === print(item) && line.scope === item.scope);
    const line = alike.find((l) => fileOf(l.ref) === fileOf(item.source.ref)) ?? alike.find((l) => project(l.ref) === project(item.source.ref)) ?? (item.scope === "all" ? alike[0] : undefined);
    if (!line) continue;
    known.set(item, line);
    // A line that moved leaves none behind.
    for (const same of alike) if (project(same.ref) === project(line.ref) || item.scope === "all") stood.add(same);
  }
  const isHere = (id: string) => [...stood].some((line) => line.fact === id);

  const vanished = old.filter((line) => !stood.has(line) && line.fact !== null);
  const linesOf = (id: string) => vanished.filter((line) => line.fact === id);
  // For matching, a fact stands where its vanished lines stood. One that still has a line here can't be edited or gone.
  const places = new Set<Fact["sources"][0]>();
  const candidates = store.facts.map((fact) => {
    const lines = isHere(fact.id) ? [] : linesOf(fact.id);
    if (lines.length === 0) return fact;
    const sources = lines.map(({ ref }) => {
      const source = { ai: "claude-code", ref: memory.held.has(project(ref)) ? ref.replace(/#\d+$/, "#moved") : ref, date: today };
      if (memory.wasRead({ ...source, ref })) places.add(source);
      return source;
    });
    return { ...fact, sources };
  });
  const compareNew = () => matchFacts(memory.found.filter((item) => !known.has(item)), candidates, (source) => places.has(source));

  let matched = compareNew();
  // A line left out for another fact stays quiet while that fact stands here, also when it was only edited.
  const edited = new Set(matched.updates.map(({ fact }) => fact.id));
  const back = [...known].filter(([, { instead }]) => instead !== undefined && !isHere(instead) && !edited.has(instead));
  if (back.length > 0) {
    for (const [item] of back) known.delete(item);
    matched = compareNew();
  }

  // A line that moved takes its fact along, so that the facts of a file keep the file's order.
  const before = Map.groupBy(old, (line) => line.fact);
  for (const [id, lines] of Map.groupBy(known, ([, line]) => line.fact)) {
    const fact = id === null ? undefined : next.get(id);
    const now = lines.map(([item]) => item.source);
    if (fact?.status !== "active" || isSame(before.get(id)?.map((line) => line.ref) ?? [], now.map(({ ref }) => ref))) continue;
    next.set(fact.id, { ...fact, sources: standAt(fact.sources, now, before.get(id)?.map((line) => line.ref)) });
  }

  /** What became of a text that was looked at in this run. */
  const decided = new Map<string, Pick<Line, "fact" | "instead">>();
  /** Lines that are gone but not settled yet, so the next run still knows them. */
  const waiting = new Set(vanished);
  /** After "only the one just found": which fact took the place of which. */
  const took = new Map<string, string>();
  const settle = (id: string) => linesOf(id).forEach((line) => waiting.delete(line));
  const saved = (id: string) => next.get(id) as Fact;
  const latest = (id: string): string => (took.has(id) ? latest(took.get(id) as string) : id);

  const byFile = Map.groupBy(memory.found, (item) => fileOf(item.source.ref));
  /** Whether a fact's line left this place. Only for the folder the line was now found in: another one can be another computer's. */
  const hasLeft = (source: Source, id: string, { source: { ref }, ...item }: Found) =>
    source.ref !== ref && project(source.ref) === project(ref) && memory.wasRead(source) && !memory.held.has(project(ref)) &&
    !(byFile.get(fileOf(source.ref)) ?? []).some((other) => print(other) === print(item) || (known.get(other) ?? decided.get(keyOf(other)))?.fact === id);
  const link = (id: string, item: Found) => {
    const { sources, ...fact } = saved(id);
    next.set(id, { ...fact, sources: standAt(sources, [item.source], sources.filter((source) => hasLeft(source, id, item)).map(({ ref }) => ref)) });
    decided.set(keyOf(item), { fact: id });
  };
  const add = (item: Found, scope = item.scope, own?: string): string => {
    // The user can let one text from two projects count everywhere. That's still one fact.
    const twin = [...next.values()].find((fact) => fact.status === "active" && fact.scope === scope && print(fact) === (own === undefined ? print(item) : print({ text: own })));
    const { source, project: _, ...found } = item;
    // The heading was part of the line the user replaced.
    const { under: __, ...bare } = found;
    const rest = own === undefined ? found : { ...bare, text: own };
    const id = twin?.id ?? idFor(item);
    if (!twin) next.set(id, { id, ...rest, scope, home: "personal", status: "active", sources: [source], approved: today, updated: today, replaces: [] });
    link(id, item);
    return id;
  };
  const refuse = (item: Found) => {
    const { source, project: _, ...rest } = item;
    const id = idFor(item);
    next.set(id, { id, ...rest, home: "personal", status: "rejected", sources: [source], approved: null, updated: today, replaces: [] });
    decided.set(keyOf(item), { fact: null });
  };
  const update = (id: string, item: Found, own?: string) => {
    const { under: _, ...rest } = saved(id);
    next.set(id, { ...rest, text: own ?? item.text, ...(own === undefined && item.under && { under: item.under }), kind: item.kind, approved: today, updated: today });
    link(id, item);
    settle(id);
  };
  const retire = (id: string) => {
    next.set(id, { ...saved(id), status: "retired", updated: today });
    settle(id);
  };

  for (const { fact, found: item } of matched.same) {
    link(fact.id, item);
    settle(fact.id);
  }
  for (const item of matched.hidden) decided.set(keyOf(item), { fact: null });

  const question = (fact: Fact, item: Found): Question => {
    const now = () => saved(latest(fact.id));
    return {
      show: () => {
        const [before, after] = twoVersions(now(), item);
        return [`Saved already: ${before}`, `Just found:    ${after}`];
      },
      text: "These two are close. What should stay?",
      choices: [{ key: "b", label: "both" }, { key: "n", label: "only the one just found" }, { key: "o", label: "only the saved one" }, LATER],
      answer: (key) => {
        const { id } = now();
        if (key === "b") add(item);
        if (key === "o") refuse(item);
        if (key === "n") {
          const mine = add(item);
          if (mine !== id) {
            retire(id);
            next.set(mine, { ...saved(mine), replaces: [...new Set([...saved(mine).replaces, id])] });
            took.set(id, mine);
          }
        }
        if (key !== "s") settle(fact.id);
      },
    };
  };
  // Changed here and in the store: that's for the user, too.
  const bothChanged = matched.updates.filter(({ fact }) => linesOf(fact.id).every((line) => line.print !== print(saved(fact.id))));
  const updates = matched.updates.filter((u) => !bothChanged.includes(u));
  const questions = [...bothChanged, ...matched.pairs];
  const asked = new Set(questions.map(({ fact }) => fact.id));

  const elsewhere = (item: Found): Item["elsewhere"] => {
    if (item.scope !== "all") return { label: "yes, and for every project", take: () => void add(item, "all") };
    return item.project ? { label: `yes, but only for the project ${oneLine(item.project)}`, take: () => void add(item, `project:${item.project}`) } : undefined;
  };
  const order = (item: Found) => `${item.scope} ${item.kind}`;
  /** Follows a decision to the fact that counts now. */
  const followed = (was: Pick<Line, "fact" | "instead">): Pick<Line, "fact" | "instead"> => {
    if (was.fact !== null && took.has(was.fact)) return { fact: null, instead: latest(was.fact) };
    return { fact: was.fact, ...(was.instead && { instead: latest(was.instead) }) };
  };
  return {
    next,
    /** Every line that stands here now, with what's decided about it, and the ones that are still waiting. */
    lines: (): Line[] => [
      ...waiting,
      ...memory.found.flatMap((item) => {
        const was = known.get(item) ?? decided.get(keyOf(item)) ?? (item.scope !== "all" ? decided.get(`all\n${print(item)}`) : undefined);
        return was ? [{ ref: item.source.ref, scope: item.scope, print: print(item), ...followed(was) }] : [];
      }),
    ],
    groups: [
      { title: "New in memory", items: [...matched.fresh].sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0)).map((item) => ({ name: factLine(item), lines: [], take: () => void add(item), reword: (text: string) => void add(item, item.scope, text), reject: () => refuse(item), elsewhere: elsewhere(item) })) },
      { title: "Changed in memory", items: updates.map(({ fact, found: item }) => {
        const [before, after] = twoVersions(fact, item);
        return { name: after, lines: [`was: ${before}`], take: () => update(fact.id, item), reword: (text: string) => update(fact.id, item, text) };
      }) },
    ] satisfies Group[],
    // A fact that's part of a question is settled there. One that may be a held-back line isn't gone.
    removed: matched.gone.filter((fact) => !asked.has(fact.id) && !linesOf(fact.id).some((line) => memory.held.has(project(line.ref)))).map((fact): Removed => ({
      name: `${factLine(fact)}${linesOf(fact.id).some((line) => line.print === print(fact)) ? "" : NEWER}`,
      everywhere: () => retire(fact.id),
      onlyHere: () => settle(fact.id),
    })),
    questions: questions.map(({ fact, found: item }) => question(fact, item)),
  };
}
