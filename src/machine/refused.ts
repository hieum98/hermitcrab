import { join } from "node:path";
import { z } from "zod";
import { readJson, writeJson } from "./folder.ts";

const Refused = z.object({ links: z.array(z.string()) });
const place = (machine: string) => join(machine, "refused.json");

/** The links in projects that the user turned down on this computer. */
export const readRefused = async (machine: string): Promise<string[]> => (await readJson(place(machine), Refused))?.links ?? [];

export async function writeRefused(machine: string, links: string[]): Promise<void> {
  const next = [...new Set(links)].sort();
  if (JSON.stringify(next) !== JSON.stringify(await readRefused(machine))) await writeJson(place(machine), { links: next });
}
