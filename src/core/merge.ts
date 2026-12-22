import type { SetupEntry } from "./types.ts";

export type Files = Map<string, SetupEntry>;
export type Combine = (last: Uint8Array, here: Uint8Array, store: Uint8Array) => Promise<Uint8Array | null>;
export interface Merged {
  path: string;
  kind: "new" | "changed" | "from-store" | "combined" | "clash" | "removed-here" | "removed-in-store" | "differs";
  here: SetupEntry | null;
  store: SetupEntry | null;
  result: SetupEntry | null;
  ask: boolean;
}
export async function mergeSetup(_last: Files | null, _here: Files, _store: Files, _combine: Combine, _unread: string[] = []): Promise<Merged[]> {
  return [];
}
