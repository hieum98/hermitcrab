import type { Plan, Written } from "../core/types.ts";

export interface Places { home: string; machine: string }
export async function applyPlan(_plan: Plan, _places: Places, _hooks: { beforeWrite?: (n: number) => void } = {}): Promise<{ run: string }> {
  return { run: "" };
}
export async function undoLast(_places: Places): Promise<{ restored: string[]; skipped: string[] } | null> {
  return null;
}
export async function recover(_places: Places): Promise<string[]> {
  return [];
}
export async function readWritten(_machine: string): Promise<Written> {
  return {};
}
