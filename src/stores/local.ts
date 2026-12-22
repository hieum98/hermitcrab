import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { mergeSetup } from "../core/merge.ts";
import type { Contents, Fact, KeyRef, Store, Version } from "../core/types.ts";
import { combineText } from "../machine/combine.ts";
import { SnapshotFolder, type Half } from "./snapshots.ts";

const isGeneral = (fact: Fact) => fact.home === "general" && fact.kind === "lesson";

/** A store in a folder on this computer: setup and lessons in one half, everything personal in the other. */
export function localStore(folder: string): Store {
  const halves = { general: new SnapshotFolder(join(folder, "general")), personal: new SnapshotFolder(join(folder, "personal")) };

  const contents = async (version: Version): Promise<Contents | null> => {
    const [general, personal] = [await joined(halves.general, version.general), await joined(halves.personal, version.personal)];
    if (!general || !personal) return null;
    return {
      setup: general.half.files,
      keys: general.half.keys,
      facts: [...general.half.facts, ...personal.half.facts].sort((a, b) => (a.id < b.id ? -1 : 1)),
      clashes: general.clashes,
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
      const general: Half = { files: next.setup, keys: next.keys, facts: facts.filter(isGeneral) };
      const personal: Half = { files: new Map(), keys: [], facts: facts.filter((fact) => !isGeneral(fact)) };
      await mkdir(folder, { recursive: true, mode: 0o700 });
      await chmod(folder, 0o700);
      // The personal half first, so a crash in between can't leave a personal fact only in the general one.
      const p = await halves.personal.write(personal, basedOn.personal);
      return { personal: p, general: await halves.general.write(general, basedOn.general) };
    },
  };
}

/** Reads several latest snapshots as one. What only one of them changed is taken from it. */
async function joined(folder: SnapshotFolder, ids: string[]): Promise<{ half: Half; clashes: Contents["clashes"] } | null> {
  const [first, ...rest] = [...ids].sort();
  if (!first) return { half: { files: new Map(), keys: [], facts: [] }, clashes: [] };
  let half = await folder.read(first);
  if (!half) return null;
  const clashes: Contents["clashes"] = [];
  for (const id of rest) {
    const newer = await folder.read(id);
    if (!newer) return null;
    const parent = await folder.commonParent(first, id);
    const base = parent ? await folder.read(parent) : null;
    const files = new Map(newer.files);
    for (const item of await mergeSetup(base?.files ?? null, half.files, newer.files, combineText)) {
      // Nobody is there to ask yet. "Removed on one side, untouched on the other" needs no question here.
      const untouched = item.kind === "removed-here" && (await sameAs(base, item.path, newer));
      const result = untouched ? null : item.result;
      if (result) files.set(item.path, result);
      else files.delete(item.path);
      if (item.ask && !untouched) clashes.push({ path: item.path, versions: [item.result, item.here] });
    }
    half = { files: new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1))), keys: joinKeys(half.keys, newer.keys), facts: joinFacts(half.facts, newer.facts) };
  }
  return { half, clashes };
}

async function sameAs(base: Half | null, path: string, other: Half): Promise<boolean> {
  const [a, b] = [base?.files.get(path), other.files.get(path)];
  return a !== undefined && b !== undefined && a.executable === b.executable && Buffer.from(a.bytes).equals(b.bytes);
}

const joinKeys = (a: KeyRef[], b: KeyRef[]): KeyRef[] => [...new Map([...a, ...b].map((key) => [`${key.name}\n${key.usedBy}`, key])).values()].sort((x, y) => (`${x.name} ${x.usedBy}` < `${y.name} ${y.usedBy}` ? -1 : 1));

/** Facts are only ever added or marked, never deleted, so both lists together hold everything. The latest mark counts. */
function joinFacts(a: Fact[], b: Fact[]): Fact[] {
  const all = new Map(a.map((fact) => [fact.id, fact]));
  for (const fact of b) {
    const other = all.get(fact.id);
    if (!other || fact.updated >= other.updated) all.set(fact.id, fact);
  }
  return [...all.values()];
}
