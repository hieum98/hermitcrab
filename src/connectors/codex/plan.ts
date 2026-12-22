import type { Plan, Setup, Written } from "../../core/types.ts";

export async function planCodex(_setup: Setup, _realHome: string, _written: Written = {}): Promise<Plan> {
  return { target: "codex", changes: [], leftOut: [] };
}
