import type { Store } from "../core/types.ts";

export function localStore(_folder: string): Store {
  const empty = { setup: new Map(), keys: [], facts: [], clashes: [], version: { general: [], personal: [] } };
  return { read: async () => empty, readAt: async () => null, write: async () => empty.version };
}
