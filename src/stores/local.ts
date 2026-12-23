import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { say, tidy } from "../core/match.ts";
import { mergeSetup, sameEntry } from "../core/merge.ts";
import { joinServers, splitServers } from "../core/servers.ts";
import { keyOf } from "../core/fixes.ts";
import type { Contents, Fact, Fix, KeyRef, Store, Version } from "../core/types.ts";
import { combineText } from "../machine/combine.ts";
import { SnapshotFolder, type Half } from "./snapshots.ts";

const isGeneral = (fact: Fact) => fact.home === "general" && fact.kind === "lesson";

/** A store in a folder on this computer: setup and lessons in one half, everything personal in the other. */
export function localStore(folder: string): Store {
  const halves = { general: new SnapshotFolder(join(folder, "general")), personal: new SnapshotFolder(join(folder, "personal")) };

  const contents = async (version: Version): Promise<Contents | null> => {
    const [general, personal] = [await joined(halves.general, version.general), await joined(halves.personal, version.personal)];
    if (!general || !personal) return null;
    // A fact in both halves was being moved when a run was cut off. The personal one counts.
    const facts = new Map([...general.half.facts, ...personal.half.facts].map((fact) => [fact.id, fact]));
    const moved = general.half.facts.flatMap((fact) => {
      const other = facts.get(fact.id);
      return other && other !== fact && other.text !== fact.text ? [[other, fact]] : [];
    });
    const factClashes = [...general.factClashes, ...personal.factClashes, ...moved];
    const fixes = joinFixes(general.half.fixes, personal.half.fixes);
    return {
      setup: general.half.files,
      keys: general.half.keys,
      facts: [...facts.values()].sort((a, b) => (a.id < b.id ? -1 : 1)),
      clashes: general.clashes,
      ...(factClashes.length > 0 && { factClashes }),
      ...(fixes.length > 0 && { fixes }),
      version,
    };
  };

  return {
    async read() {
      const version = { general: await halves.general.heads(), personal: await halves.personal.heads() };
      return (await contents(version)) as Contents; // heads always exist
    },
    readAt: contents,
    async write(next, basedOn) {
      const facts = [...next.facts].sort((a, b) => (a.id < b.id ? -1 : 1));
      const general: Half = { files: next.setup, keys: next.keys, facts: facts.filter(isGeneral), fixes: joinFixes(next.fixes).filter((fix) => !isPersonal(fix)) };
      const personal: Half = { files: new Map(), keys: [], facts: facts.filter((fact) => !isGeneral(fact)), fixes: joinFixes(next.fixes).filter(isPersonal) };
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await chmod(folder, 0o700);
      // The personal half first, so a crash in between can't leave a personal fact only in the general one.
      const p = await halves.personal.write(personal, basedOn.personal);
      return { personal: p, general: await halves.general.write(general, basedOn.general) };
    },
  };
}

interface Joined {
  half: Half;
  clashes: Contents["clashes"];
  factClashes: Fact[][];
}

/** Reads several latest snapshots as one. What only one of them changed is taken from it. */
async function joined(folder: SnapshotFolder, ids: string[]): Promise<Joined | null> {
  const clashes: Contents["clashes"] = [];
  const factClashes: Fact[][] = [];
  let nodes: { half: Half; history: Set<string>; last: string }[] = [];
  for (const id of [...ids].sort()) {
    const half = await folder.read(id);
    if (!half) return null;
    nodes.push({ half: ids.length > 1 ? { ...half, files: splitServers(half.files) } : half, history: await folder.history(id), last: id });
  }
  while (nodes.length > 1) {
    // The two that parted most recently go first, so that each pair is compared with its own nearest parent.
    const pairs = nodes.flatMap((a, i) => nodes.slice(i + 1).map((b) => ({ a, b, parent: [...a.history].filter((id) => b.history.has(id)).sort().at(-1) ?? "" })));
    const { a, b, parent } = pairs.sort((x, y) => (x.parent > y.parent ? -1 : 1))[0] as (typeof pairs)[0];
    const [older, newer] = a.last < b.last ? [a, b] : [b, a];
    const from = parent ? await folder.read(parent) : null;
    const base = from && { ...from, files: splitServers(from.files) };
    const files = new Map(newer.half.files);
    for (const item of await mergeSetup(base?.files ?? null, older.half.files, newer.half.files, combineText)) {
      // Nobody is there to ask yet. "Removed on one side, untouched on the other" needs no question here.
      const untouched = item.kind === "removed-here" && sameEntry(base?.files.get(item.path), item.store);
      const result = untouched ? null : item.result;
      if (result) files.set(item.path, result);
      else files.delete(item.path);
      if (item.ask && !untouched) clashes.push({ path: item.path, versions: [item.result, item.here] });
    }
    const facts = joinFacts(base?.facts ?? [], older.half.facts, newer.half.facts);
    factClashes.push(...facts.clashes);
    const half = { files: new Map([...files].sort(([x], [y]) => (x < y ? -1 : 1))), keys: joinKeys(older.half.keys, newer.half.keys), facts: facts.facts, fixes: joinFixes(older.half.fixes, newer.half.fixes) };
    nodes = [...nodes.filter((node) => node !== a && node !== b), { half, history: new Set([...a.history, ...b.history]), last: newer.last }];
  }
  const half = nodes[0]?.half ?? { files: new Map(), keys: [], facts: [] };
  return { half: ids.length > 1 ? { ...half, files: new Map([...joinServers(half.files)].sort(([x], [y]) => (x < y ? -1 : 1))) } : half, clashes, factClashes };
}

/** A fix for a fact holds the fact's own words, so it goes where the fact is. */
const isPersonal = (fix: Fix) => fix.place.startsWith("fact:");

/** One fix per line. Of two, the later one counts, and on every computer the same one. */
export function joinFixes(...lists: (Fix[] | undefined)[]): Fix[] {
  const out = new Map<string, Fix>();
  const rank = (fix: Fix) => `${fix.updated} ${fix.to ?? ""}`; // the text only settles a tie
  for (const fix of lists.flatMap((list) => list ?? [])) {
    const key = `${fix.ai}\n${keyOf(fix)}`;
    const other = out.get(key);
    if (!other || rank(fix) > rank(other)) out.set(key, fix);
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, fix]) => fix);
}

const joinKeys = (a: KeyRef[], b: KeyRef[]): KeyRef[] => [...new Map([...a, ...b].map((key) => [`${key.name}\n${key.usedBy}`, key])).values()].sort((x, y) => (`${x.name} ${x.usedBy}` < `${y.name} ${y.usedBy}` ? -1 : 1));

/** Compares facts one by one, field by field, with the version both sides started from. */
function joinFacts(base: Fact[], older: Fact[], newer: Fact[]): { facts: Fact[]; clashes: Fact[][] } {
  const [b, o, n] = [base, older, newer].map((list) => new Map(list.map((fact) => [fact.id, fact]))) as [Map<string, Fact>, Map<string, Fact>, Map<string, Fact>];
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  const facts: Fact[] = [];
  const clashes: Fact[][] = [];
  for (const id of new Set([...o.keys(), ...n.keys()])) {
    const [was, one, two] = [b.get(id), o.get(id), n.get(id)];
    if (!one || !two) {
      // Taken out on one side: that counts, unless the other side changed it.
      const left = one ?? two;
      if (left && !same(left, was)) facts.push(left);
      continue;
    }
    const joined: Fact = { ...two };
    let clash = false;
    const settle = <K extends "text" | "under" | "kind" | "scope" | "home" | "status">(field: K) => {
      if (same(one[field], two[field]) || same(one[field], was?.[field])) return;
      if (same(two[field], was?.[field])) joined[field] = one[field];
      else clash = true;
    };
    (["text", "under", "kind", "scope", "home", "status"] as const).forEach(settle);
    joined.sources = [...new Map([...one.sources, ...two.sources].map((source) => [`${source.ai}\n${source.ref}`, source])).values()];
    joined.replaces = [...new Set([...one.replaces, ...two.replaces])];
    joined.updated = one.updated > two.updated ? one.updated : two.updated;
    if (joined.under === undefined) delete joined.under;
    facts.push(joined);
    if (clash) clashes.push([joined, one]);
  }
  return { facts: joinTwins(facts, new Set(clashes.flat().map((fact) => fact.id))), clashes };
}

/** One fact that two computers each added. The lower id stays, so every computer picks the same one. */
function joinTwins(facts: Fact[], open: Set<string>): Fact[] {
  const out = new Map<string, Fact>();
  for (const fact of [...facts].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const key = fact.status === "active" && !open.has(fact.id) ? `${fact.scope}\n${fact.home}\n${tidy(say(fact))}` : fact.id;
    const twin = out.get(key);
    out.set(key, twin ? { ...twin, sources: [...new Map([...twin.sources, ...fact.sources].map((source) => [`${source.ai}\n${source.ref}`, source])).values()], replaces: [...new Set([...twin.replaces, ...fact.replaces])], updated: twin.updated > fact.updated ? twin.updated : fact.updated } : fact);
  }
  return [...out.values()];
}
