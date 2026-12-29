import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { shownPath } from "../core/paths.ts";
import type { Change, Contents, KeyRef, Plan, SetupEntry } from "../core/types.ts";
import type { Job } from "./push.ts";
import { changedLines, count, oneLine } from "./words.ts";

const WORD = { create: "new", update: "change", delete: "remove" };

/** Shows what would change in Codex: every file, every command it could then run, and the keys it needs. */
export async function showPlan(plan: Plan, contents: Contents, { home, terminal, env }: Job): Promise<void> {
  const { changes } = plan;
  terminal.say(`\nCodex: ${count(changes.length, "file")} would change.`);
  for (const change of changes) terminal.say([`  ${WORD[change.action].padEnd(6)}  ${oneLine(shownPath(change.path, home))}`, `          ${oneLine(change.why)}`, ...(await linesOf(home, change)).map((line) => `          ${line}`)].join("\n"));
  const runs = [...new Set(changes.flatMap((change) => change.runs.map(oneLine)))];
  if (runs.length > 0) terminal.say(["\nCodex could then run, or connect to:", ...runs.map((command) => `  ${command}`)].join("\n"));
  const keys = keysOf(plan, contents);
  if (keys.length > 0) terminal.say(["\nKeys stay out of the files. The shell that starts Codex has to hold them:", ...keys.map((key) => `  ${key.name}, for the server ${oneLine(key.usedBy)}: ${env[key.name] ? "set" : "not set yet"}`)].join("\n"));
  if (changes.some((change) => change.action === "create" && change.path.endsWith("/SKILL.md"))) terminal.say("\nCodex shows its model only the names of skills. If it doesn't pick one by itself, name it in your request.");
}

/** The keys that the servers in this plan need. */
export function keysOf(plan: Plan, contents: Contents): KeyRef[] {
  const lost = new Set(plan.leftOut.map((l) => l.item));
  return plan.changes.some((change) => change.path.endsWith("config.toml")) ? contents.keys.filter((key) => !lost.has(`server ${key.usedBy}`)) : [];
}

/** Tells one plan from another. */
export const printOf = (plan: Plan): string => JSON.stringify([plan.changes.map((c) => [c.path, c.action, c.after && createHash("sha256").update(c.after).digest("hex"), c.executable]), plan.leftOut]);

/** Exactly the lines Hermitcrab marks its own parts with. Nothing else may be left out. */
const MARK = /^[-+] (?:<!-- hermitcrab:\w+:(?:start|end [0-9a-f]*) -->|# hermitcrab:start|# hermitcrab:end \{(?:"[^"]*":"[0-9a-f]*",?)*\})$/;

/** The lines that differ, for a file that changes and for a new AGENTS.md or config.toml. The user's own lines never do. */
async function linesOf(home: string, change: Change): Promise<string[]> {
  if (!change.after || (change.action === "create" && !change.shared)) return [];
  const path = join(home, change.path);
  const mode = change.action === "create" ? 0 : (await stat(path)).mode;
  const now: SetupEntry | null = change.action === "create" ? null : { bytes: await readFile(path), executable: (mode & 0o111) !== 0 };
  return changedLines(now, { bytes: change.after, executable: change.shared ? (now?.executable ?? false) : change.executable }).filter((line) => !MARK.test(line));
}
