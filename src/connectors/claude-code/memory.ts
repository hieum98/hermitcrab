import type { Found, LeftOut, Source } from "../../core/types.ts";

export interface Memory { found: Found[]; leftOut: LeftOut[]; wasRead: (source: Source) => boolean }
export async function collectMemory(_realHome: string, _today: string): Promise<Memory> {
  return { found: [], leftOut: [], wasRead: () => false };
}
