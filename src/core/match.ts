import type { Fact, Found } from "./types.ts";

export const tidy = (_text: string): string => "";

export interface Matched {
  hidden: Found[];
  same: { fact: Fact; found: Found }[];
  updates: { fact: Fact; found: Found }[];
  pairs: { fact: Fact; found: Found }[];
  fresh: Found[];
  gone: Fact[];
}
export function matchFacts(_found: Found[], _saved: Fact[]): Matched {
  return { hidden: [], same: [], updates: [], pairs: [], fresh: [], gone: [] };
}
