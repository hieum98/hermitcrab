import { z } from "zod";

/** One file of a setup, with its contents. */
export interface SetupEntry {
  bytes: Uint8Array;
  executable: boolean;
}

/** A key a setup needs. Only its name is ever kept. */
export const KeyRef = z.object({ name: z.string(), usedBy: z.string() });
export type KeyRef = z.infer<typeof KeyRef>;

/** Something that didn't carry over, and why, in words for the user. */
export const LeftOut = z.object({ item: z.string(), reason: z.string() });
export type LeftOut = z.infer<typeof LeftOut>;

/** A setup in rulesync's layout: paths like "skills/review/SKILL.md". */
export interface Setup {
  files: Map<string, SetupEntry>;
  keys: KeyRef[];
  leftOut: LeftOut[];
  /** Paths, or folders ending in "/", that couldn't be read this time. Their absence doesn't mean the user removed them. */
  unread?: string[];
}

/** One change to an AI's files. Nothing is written until the user agrees. */
export interface Change {
  /** Relative to the home folder. */
  path: string;
  action: "create" | "update" | "delete";
  /** Hash of the file now, or null when there is none. */
  before: string | null;
  after: Uint8Array | null;
  executable: boolean;
  why: string;
  /** Commands this change lets the AI run. */
  runs: string[];
}

export interface Plan {
  target: "codex";
  changes: Change[];
  leftOut: LeftOut[];
}

/** Path to hash: what Hermitcrab itself last wrote. */
export type Written = Record<string, string>;
