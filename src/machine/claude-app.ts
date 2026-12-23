import { join } from "node:path";
import { z } from "zod";
import { readJson, writeJson } from "./folder.ts";

const ClaudeApp = z.object({
  /** Fact id to text: what a check found in Claude's memory, or the user said is there. */
  there: z.record(z.string(), z.string()),
  /** When a message was last handed over, in milliseconds. An export of Claude's memory from before says nothing about it. */
  asked: z.number(),
});
export type ClaudeApp = z.infer<typeof ClaudeApp>;

const path = (machine: string) => join(machine, "claude-app.json");
export const readClaudeApp = async (machine: string): Promise<ClaudeApp> => (await readJson(path(machine), ClaudeApp)) ?? { there: {}, asked: 0 };
export const writeClaudeApp = (machine: string, state: ClaudeApp): Promise<void> => writeJson(path(machine), state);
