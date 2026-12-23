import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { Kind } from "../core/types.ts";
import { readJson, writeJson } from "./folder.ts";

const Read = z.record(z.string(), z.object({
  /** Of the user's own messages in it. */
  print: z.string(),
  /** An AI read it, or the user said no to that. Else only the text rules did, for want of an AI. */
  offered: z.boolean(),
}));
export type Read = z.infer<typeof Read>;

const Waiting = z.object({
  read: Read,
  facts: z.array(z.object({ text: z.string(), kind: Kind, chat: z.string(), title: z.string(), date: z.string(), quote: z.string(), isPrivate: z.boolean(), later: z.boolean().optional() })),
});
/** Found, but the user hasn't decided yet. It's kept so that nothing is read twice, and deleted after that. */
export type Waiting = z.infer<typeof Waiting>;

const readPath = (machine: string) => join(machine, "chats.json");
const waitingPath = (machine: string) => join(machine, "chat-facts.json");

export const printOfChat = (words: string[]): string => createHash("sha256").update(words.join("\n\n")).digest("hex").slice(0, 16);

/** Which chats were read and settled on this computer. */
export const readChats = async (machine: string): Promise<Read> => (await readJson(readPath(machine), Read)) ?? {};
export const readWaiting = async (machine: string): Promise<Waiting> => (await readJson(waitingPath(machine), Waiting)) ?? { read: {}, facts: [] };
export const keepWaiting = (machine: string, waiting: Waiting): Promise<void> => writeJson(waitingPath(machine), waiting);

/** Everything found is decided now, but for `rest`. */
export async function settleChats(machine: string, read: Read, rest: Waiting): Promise<void> {
  await writeJson(readPath(machine), Object.fromEntries(Object.entries(read).sort(([a], [b]) => (a < b ? -1 : 1))));
  if (rest.facts.length > 0) await keepWaiting(machine, rest);
  else await rm(waitingPath(machine), { force: true });
}
