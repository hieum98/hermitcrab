import { isServer, isWhole } from "./servers.ts";
import type { SetupEntry } from "./types.ts";

export type Files = Map<string, SetupEntry>;
/** Combines two edits of one text, or returns null when they overlap. */
export type Combine = (last: Uint8Array, here: Uint8Array, store: Uint8Array) => Promise<Uint8Array | null>;

/** One file that this computer and the store don't agree on. Files that need nothing aren't listed. */
export interface Merged {
  path: string;
  kind: "new" | "changed" | "from-store" | "combined" | "clash" | "removed-here" | "removed-in-store" | "differs";
  here: SetupEntry | null;
  store: SetupEntry | null;
  /** What the store should hold, unless the user decides otherwise. */
  result: SetupEntry | null;
  /** Whether only the user can settle it. */
  ask: boolean;
}

export const sameEntry = (a: SetupEntry | null | undefined, b: SetupEntry | null | undefined): boolean => {
  if (!a || !b) return !a && !b;
  return a.executable === b.executable && a.bytes.length === b.bytes.length && a.bytes.every((byte, i) => byte === b.bytes[i]);
};

/** Whether a path is one that couldn't be read, or stands in a folder that couldn't. */
export const isUnread = (path: string, unread: string[]): boolean => unread.some((u) => u === path || (u.endsWith("/") && path.startsWith(u)));

/** Compares three versions: what was last agreed, what's here now and what the store holds. Null `last`: a new computer. */
export async function mergeSetup(last: Files | null, here: Files, store: Files, combine: Combine, unread: string[] = []): Promise<Merged[]> {
  const out: Merged[] = [];
  const paths = [...new Set([...(last?.keys() ?? []), ...here.keys(), ...store.keys()])].sort();
  for (const path of paths) {
    const [l, h, s] = [last?.get(path) ?? null, here.get(path) ?? null, store.get(path) ?? null];
    if (sameEntry(h, s) || (!h && isUnread(path, unread))) continue;
    const add = (kind: Merged["kind"], result: SetupEntry | null, ask = false) => out.push({ path, kind, here: h, store: s, result, ask });
    if (!l) {
      if (!s) add("new", h);
      else if (!h) add("from-store", s);
      else add("differs", s, true);
    } else if (!h) add("removed-here", s, true);
    else if (sameEntry(l, h)) add(s ? "from-store" : "removed-in-store", s);
    else if (sameEntry(l, s)) add("changed", h);
    else {
      const bytes = s ? await combine(l.bytes, h.bytes, s.bytes) : null;
      if (s && bytes && (!isServer(path) || isWhole(bytes))) add("combined", { bytes, executable: l.executable === h.executable ? s.executable : h.executable });
      else add("clash", s, true);
    }
  }
  return out;
}
