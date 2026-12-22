import { createHash, randomUUID } from "node:crypto";
import { chmod, mkdir, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { Fact, KeyRef, UserError, type SetupEntry } from "../core/types.ts";
import { readJson, writeSafely } from "../machine/folder.ts";

const Snapshot = z.object({
  format: z.literal("hermitcrab/1"),
  /** The snapshots this one was made from. */
  parents: z.array(z.string()),
  time: z.string(),
  files: z.record(z.string(), z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/), executable: z.boolean() })),
  keys: z.array(KeyRef),
  facts: z.array(Fact),
});
type Snapshot = z.infer<typeof Snapshot>;

/** What one half of a store holds. */
export interface Half {
  files: Map<string, SetupEntry>;
  keys: KeyRef[];
  facts: Fact[];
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
    return readJson(join(this.#folder, "snapshots", `${id}.json`), Snapshot);
  }

  /** The snapshots that no other one was made from. More than one: two computers saved at the same time. */
  async heads(): Promise<string[]> {
    const ids = await this.#ids();
    const parents = new Set((await Promise.all(ids.map((id) => this.#load(id)))).flatMap((s) => s?.parents ?? []));
    return ids.filter((id) => !parents.has(id));
  }

  /** The newest snapshot that two others were both made from. */
  async commonParent(a: string, b: string): Promise<string | null> {
    const above = async (id: string): Promise<Set<string>> => {
      const all = new Set<string>();
      for (const queue = [id]; queue.length > 0;) {
        const at = queue.pop() ?? "";
        if (all.has(at)) continue;
        all.add(at);
        queue.push(...((await this.#load(at))?.parents ?? []));
      }
      return all;
    };
    const [one, two] = await Promise.all([above(a), above(b)]);
    return [...one].filter((id) => two.has(id)).sort().at(-1) ?? null;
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
        throw new UserError("damaged", `${file} is damaged or missing, so Hermitcrab stopped. Nothing was changed. Put back a good copy of the store's folder.`);
      }
      files.set(path, { bytes: new Uint8Array(bytes), executable: entry.executable });
    }
    return { files, keys: snapshot.keys, facts: snapshot.facts };
  }

  /** Adds a snapshot, unless it would say the same as the only one it's based on. */
  async write(half: Half, parents: string[]): Promise<string[]> {
    for (const path of half.files.keys()) checkPath(path);
    const next = {
      files: Object.fromEntries([...half.files].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, entry]) => [path, { hash: hash(entry.bytes), executable: entry.executable }])),
      keys: half.keys,
      facts: half.facts,
    };
    const [only, ...more] = parents;
    const old = only && more.length === 0 ? await this.#load(only) : null;
    if (old && JSON.stringify([old.files, old.keys, old.facts]) === JSON.stringify([next.files, next.keys, next.facts])) return parents;
    if (parents.length === 0 && half.files.size + half.keys.length + half.facts.length === 0) return parents;

    await mkdir(this.#folder, { recursive: true, mode: 0o700 });
    await chmod(this.#folder, 0o700);
    // Contents first: a run cut off here leaves spare files, never a snapshot that points to nothing.
    for (const entry of half.files.values()) {
      const file = join(this.#folder, "files", hash(entry.bytes));
      const there = await stat(file).catch(() => null);
      if (there?.size !== entry.bytes.length) await writeSafely(file, entry.bytes);
    }
    const now = new Date().toISOString();
    const last = (await this.#ids()).at(-1)?.split("-")[0] ?? "";
    // Later snapshots sort later, also when two are made within one millisecond or a clock runs behind.
    let stamp = now.replace(/[-:.]/g, "");
    if (stamp <= last) stamp = `${last}0`;
    const id = `${stamp}-${randomUUID().slice(0, 8)}`;
    await writeSafely(join(this.#folder, "snapshots", `${id}.json`), `${JSON.stringify({ format: "hermitcrab/1", parents, time: now, ...next } satisfies Snapshot, null, 2)}\n`);
    return [id];
  }
}
