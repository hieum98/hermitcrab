import { createHash } from "node:crypto";
import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Files } from "../core/merge.ts";
import { UserError } from "../core/types.ts";
import { readJson, writeJson, writeSafely } from "./folder.ts";

const State = z.object({
  /** The setup as this computer had it at the last push. Contents stand in base/, named by hash. */
  files: z.record(z.string(), z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/), executable: z.boolean() })),
  /** Every line of memory this computer had at the last push, and what the user decided about it. */
  lines: z.array(z.object({
    ref: z.string(),
    scope: z.string(),
    /** Of the text, tidied. */
    print: z.string(),
    /** The fact it became. Null: the user didn't want it. */
    fact: z.string().nullable(),
    /** The fact the user took instead. While that one stands here, this line stays quiet. */
    instead: z.string().optional(),
  })),
});

export type Line = z.infer<typeof State>["lines"][number];

/** What this computer and the store last agreed on. */
export interface Agreed {
  files: Files;
  lines: Line[];
}

const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const statePath = (machine: string) => join(machine, "state.json");

/** Null on a computer that never pushed. */
export async function readState(machine: string, again = true): Promise<Agreed | null> {
  const state = await readJson(statePath(machine), State);
  if (!state) return null;
  const files: Files = new Map();
  for (const [path, entry] of Object.entries(state.files)) {
    const from = join(machine, "base", entry.hash);
    const bytes = await readFile(from).catch(() => null);
    // A run that only looks takes no lock, so a push may just have cleaned up. Then a second look helps.
    if (!bytes && again) return readState(machine, false);
    if (!bytes || hash(bytes) !== entry.hash) {
      throw new UserError("damaged", `${from} is damaged or missing, so Hermitcrab stopped. Nothing was changed. Put it back, or delete ${statePath(machine)} to compare everything afresh.`);
    }
    files.set(path, { bytes, executable: entry.executable });
  }
  return { files, lines: state.lines };
}

const sorted = <T>(entries: Iterable<[string, T]>): Record<string, T> => Object.fromEntries([...entries].sort(([a], [b]) => (a < b ? -1 : 1)));

/** Writes only when something differs. The contents go first, so the state never names one that isn't there. */
export async function writeState(machine: string, agreed: Agreed): Promise<void> {
  const next = { files: sorted([...agreed.files].map(([path, e]) => [path, { hash: hash(e.bytes), executable: e.executable }])), lines: [...agreed.lines].sort((a, b) => (`${a.ref} ${a.print}` < `${b.ref} ${b.print}` ? -1 : 1)) };
  const base = join(machine, "base");
  const there = new Set(await readdir(base).catch(() => []));
  const wanted = new Set<string>();
  for (const entry of agreed.files.values()) {
    const name = hash(entry.bytes);
    wanted.add(name);
    if (!there.has(name)) await writeSafely(join(base, name), entry.bytes);
  }
  if (JSON.stringify(await readJson(statePath(machine), State)) !== JSON.stringify(next)) await writeJson(statePath(machine), next);
  for (const name of there) if (!wanted.has(name)) await rm(join(base, name), { force: true });
}
