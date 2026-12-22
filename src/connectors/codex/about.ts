import type { Fact, SetupEntry } from "../../core/types.ts";

export const BLOCK_LIMIT = 4096;
export function writeAbout(_facts: Fact[], _skillName: string | null): { block: string; files: Map<string, SetupEntry> } {
  return { block: "", files: new Map() };
}
