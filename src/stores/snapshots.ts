import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { Fact, Fix, KeyRef, UserError, type SetupEntry } from "../core/types.ts";
import { readJson, writeSafely } from "../machine/folder.ts";

const Snapshot = z.object({
  format: z.literal("hermitcrab/1"),
  /** The snapshots this one was made from. */
  parents: z.array(z.string()),
  time: z.string(),
  files: z.record(z.string(), z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/), executable: z.boolean() })),
  keys: z.array(KeyRef),
  facts: z.array(Fact),
  /** Left out when there are none, so that a store from before stays valid. */
  fixes: z.array(Fix).min(1).optional(),
  /** A hash of everything above, so that even one changed letter shows. */
  sum: z.string(),
});
type Snapshot = z.infer<typeof Snapshot>;

// Parsed first, so that the order of a record's fields makes no difference.
const sumOf = ({ format, parents, time, files, keys, facts, fixes }: Omit<Snapshot, "sum">) => hash(new TextEncoder().encode(JSON.stringify([format, parents, time, files, keys.map((key) => KeyRef.parse(key)), facts.map((fact) => Fact.parse(fact)), ...(fixes ? [fixes.map((fix) => Fix.parse(fix))] : [])])));
const damaged = (path: string) => new UserError("damaged", `${path} is damaged or missing, so Hermitcrab stopped. Nothing was changed. Put back a good copy of the store's folder.`);

/** What one half of a store holds. */
export interface Half {
  files: Map<string, SetupEntry>;
  keys: KeyRef[];
  facts: Fact[];
  fixes?: Fix[];
}

const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const ID = /^[0-9TZ]{16,}-[0-9a-f]{8}$/;

/** Refuses a path that could lead out of a folder, on any system. */
export function checkPath(path: string): void {
  const parts = path.split("/");
  if (!path || path.includes("\\") || path.includes("\0") || /^[A-Za-z]:/.test(path) || parts.some((p) => p === "" || p === "." || p === "..")) {
    throw new UserError("unsafe-path", "The store names a file with a path that could lead out of its folder, so Hermitcrab stopped. Nothing was changed.");
  }
}

/** A folder of snapshots that are only ever added, never changed. File contents stand beside them, named by hash. */
export class SnapshotFolder {
  readonly #folder: string;
  constructor(folder: string) {
    this.#folder = folder;
  }

  async #ids(): Promise<string[]> {
    const names = await readdir(join(this.#folder, "snapshots")).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
    return names.filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -5)).filter((id) => ID.test(id)).sort();
  }

  async #load(id: string): Promise<Snapshot | null> {
    if (!ID.test(id)) return null;
    const path = join(this.#folder, "snapshots", `${id}.json`);
    const snapshot = await readJson(path, Snapshot);
    if (snapshot && sumOf(snapshot) !== snapshot.sum) throw damaged(path);
    return snapshot;
  }

  /** The snapshots that no other one was made from. More than one: two computers saved at the same time. */
  async heads(): Promise<string[]> {
    const ids = await this.#ids();
    const parents = new Set((await Promise.all(ids.map((id) => this.#load(id)))).flatMap((s) => s?.parents ?? []));
    return ids.filter((id) => !parents.has(id));
  }

  /** A snapshot and every one it was made from. */
  async history(id: string): Promise<Set<string>> {
    const all = new Set<string>();
    for (const queue = [id]; queue.length > 0;) {
      const at = queue.pop() ?? "";
      if (all.has(at)) continue;
      all.add(at);
      queue.push(...((await this.#load(at))?.parents ?? []));
    }
    return all;
  }

  async read(id: string): Promise<Half | null> {
    const snapshot = await this.#load(id);
    if (!snapshot) return null;
    const files = new Map<string, SetupEntry>();
    for (const [path, entry] of Object.entries(snapshot.files).sort(([a], [b]) => (a < b ? -1 : 1))) {
      checkPath(path);
      const file = join(this.#folder, "files", entry.hash);
      const bytes = await readFile(file).catch(() => null);
      if (!bytes || hash(bytes) !== entry.hash) {
        throw damaged(file);
      }
      files.set(path, { bytes: new Uint8Array(bytes), executable: entry.executable });
    }
    return { files, keys: snapshot.keys, facts: snapshot.facts, ...(snapshot.fixes && { fixes: snapshot.fixes }) };
  }

  /** Adds a snapshot, unless it would say the same as the only one it's based on. */
  async write(half: Half, parents: string[]): Promise<string[]> {
    for (const path of half.files.keys()) checkPath(path);
    const next = {
      files: Object.fromEntries([...half.files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, entry]) => [path, { hash: hash(entry.bytes), executable: entry.executable }])),
      keys: half.keys,
      facts: half.facts,
      ...(half.fixes?.length && { fixes: half.fixes }),
    };
    const [only, ...more] = parents;
    const old = only && more.length === 0 ? await this.#load(only) : null;
    if (old && JSON.stringify([old.files, old.keys, old.facts, old.fixes ?? []]) === JSON.stringify([next.files, next.keys, next.facts, half.fixes ?? []])) return parents;
    if (parents.length === 0 && half.files.size + half.keys.length + half.facts.length === 0) return parents;

    await mkdir(this.#folder, { recursive: true, mode: 0o700 });
    await chmod(this.#folder, 0o700);
    // Contents first: a run cut off here leaves spare files, never a snapshot that points to nothing.
    for (const entry of half.files.values()) {
      const file = join(this.#folder, "files", hash(entry.bytes));
      const there = await readFile(file).catch(() => null);
      if (!there || hash(there) !== hash(entry.bytes)) await writeSafely(file, entry.bytes);
    }
    const now = new Date().toISOString();
    const last = (await this.#ids()).at(-1)?.split("-")[0] ?? "";
    // Later snapshots sort later, also when two are made within one millisecond or a clock runs behind.
    let stamp = now.replace(/[-:.]/g, "");
    if (stamp <= last) stamp = `${last}0`;
    const id = `${stamp}-${randomUUID().slice(0, 8)}`;
    const snapshot = { format: "hermitcrab/1" as const, parents, time: now, ...next };
    await writeSafely(join(this.#folder, "snapshots", `${id}.json`), `${JSON.stringify({ ...snapshot, sum: sumOf(snapshot) } satisfies Snapshot, null, 2)}\n`);
    return [id];
  }
}
