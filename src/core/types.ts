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
  /** Relative to the home folder. Absolute for a link in a project. */
  path: string;
  action: "create" | "update" | "delete";
  /** Hash of the file now, or null when there is none. */
  before: string | null;
  after: Uint8Array | null;
  executable: boolean;
  why: string;
  /** Commands this change lets the AI run. */
  runs: string[];
  /** The user has text of their own in this file, so its permissions stay as they are. */
  shared?: boolean;
  /** Not a file but a link with this target, relative to the folder it stands in. `after` holds the same as text. */
  link?: string;
}

export interface Plan {
  target: "codex";
  changes: Change[];
  leftOut: LeftOut[];
}

/** Path to hash: what Hermitcrab itself last wrote. */
export type Written = Record<string, string>;

/** Where a fact was found. `ref` is the file and the place in it. */
export const Source = z.object({
  ai: z.string(),
  ref: z.string(),
  date: z.string(),
  /** The user's exact words, for a fact from a chat. */
  quote: z.string().optional(),
});
export type Source = z.infer<typeof Source>;

export const Kind = z.enum(["preference", "fact", "person", "project", "instruction", "note", "lesson"]);
export type Kind = z.infer<typeof Kind>;

/** Something an AI knows, in the user's own words. */
export const Fact = z.object({
  id: z.string(),
  text: z.string(),
  /** The heading it stood under, which can turn its meaning around ("Never do these"). */
  under: z.string().optional(),
  kind: Kind,
  /** "all", or "project:<name>". */
  scope: z.string(),
  home: z.enum(["personal", "general"]),
  status: z.enum(["active", "retired", "rejected"]),
  sources: z.array(Source).min(1),
  approved: z.string().nullable(),
  updated: z.string(),
  replaces: z.array(z.string()),
});
export type Fact = z.infer<typeof Fact>;

/** What one AI gets in place of a line that doesn't fit it. */
export const Fix = z.object({
  ai: z.enum(["codex"]),
  /** A path in the setup, or "fact:<id>". */
  place: z.string(),
  /** The whole line, without the spaces around it. */
  line: z.string(),
  /** Null: the user wants it left as it is. */
  to: z.string().nullable(),
  /** To the millisecond, since two computers may decide on the same day. */
  updated: z.string(),
});
export type Fix = z.infer<typeof Fix>;

/** A fact as it was just collected, before anyone decided about it. */
export type Found = Pick<Fact, "text" | "under" | "kind" | "scope"> & {
  source: Source;
  /** The project whose memory it stood in, for when the user wants it to count only there. */
  project?: string;
};

/** The latest snapshots of each half. More than one means two computers saved at the same time. */
export const Version = z.object({ general: z.array(z.string()), personal: z.array(z.string()) });
export type Version = z.infer<typeof Version>;

/** Everything a store holds. */
export interface Contents {
  setup: Map<string, SetupEntry>;
  keys: KeyRef[];
  facts: Fact[];
  /** Files that two computers changed differently. The first version is the one in `setup`. */
  clashes: { path: string; versions: (SetupEntry | null)[] }[];
  /** Facts that two computers changed differently. The first version is the one in `facts`. */
  factClashes?: Fact[][];
  /** Lines that one AI gets in other words. */
  fixes?: Fix[];
  version: Version;
}

export interface Store {
  read(): Promise<Contents>;
  /** The contents as they were at a version, or null when the store doesn't have it. */
  readAt(version: Version): Promise<Contents | null>;
  /** Saves new snapshots on top of `basedOn` and returns their version. Never changes an old one. */
  write(next: Pick<Contents, "setup" | "keys" | "facts" | "fixes">, basedOn: Version): Promise<Version>;
}

/** An error with a message for the user: what happened, whether anything was saved, what to do next. */
export class UserError extends Error {
  readonly code: "damaged" | "busy" | "changed" | "unsafe-path" | "failed";
  constructor(code: UserError["code"], message: string) {
    super(message);
    this.name = "UserError";
    this.code = code;
  }
}
