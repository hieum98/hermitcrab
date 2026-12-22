import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { applyPlan, readWritten } from "../apply/apply.ts";
import { planCodex } from "../connectors/codex/plan.ts";
import type { Change, Contents, SetupEntry } from "../core/types.ts";
import type { Job } from "./push.ts";
import { askOr } from "./terminal.ts";
import { changedLines, count, oneLine, reasons } from "./words.ts";

const WORD = { create: "new", update: "change", delete: "remove" };

/** Shows what would change in Codex, and writes it after a yes. Returns whether there was anything to decide. */
export async function pull(job: Job, contents: Contents, env: NodeJS.ProcessEnv, hint = ""): Promise<boolean> {
  const { home, machine, terminal, dry } = job;
  const plan = await planCodex({ files: contents.setup, keys: contents.keys, leftOut: [] }, home, await readWritten(machine), contents.facts);
  const leftOut = [...reasons(plan.leftOut), ...(hint ? [hint] : [])];
  const { changes } = plan;
  if (changes.length === 0) {
    terminal.say("Codex: nothing has changed, so nothing is written.");
    if (leftOut.length > 0) terminal.say(["\nNot moved, or not the same in Codex:", ...leftOut].join("\n"));
    return false;
  }

  terminal.say(`\nCodex: ${count(changes.length, "file")} would change.`);
  for (const change of changes) terminal.say([`  ${WORD[change.action].padEnd(6)}  ~/${oneLine(change.path)}`, `          ${oneLine(change.why)}`, ...(await linesOf(home, change)).map((line) => `          ${line}`)].join("\n"));
  const runs = [...new Set(changes.flatMap((change) => change.runs.map(oneLine)))];
  if (runs.length > 0) terminal.say(["\nCodex could then run, or connect to:", ...runs.map((command) => `  ${command}`)].join("\n"));
  const lost = new Set(plan.leftOut.map((l) => l.item));
  const keys = changes.some((change) => change.path.endsWith("config.toml")) ? contents.keys.filter((key) => !lost.has(`server ${key.usedBy}`)) : [];
  if (keys.length > 0) terminal.say(["\nKeys stay out of the files. The shell that starts Codex has to hold them:", ...keys.map((key) => `  ${key.name}, for the server ${oneLine(key.usedBy)}: ${env[key.name] ? "set" : "not set yet"}`)].join("\n"));
  if (changes.some((change) => change.action === "create" && change.path.endsWith("/SKILL.md"))) terminal.say("\nCodex shows its model only the names of skills. If it doesn't pick one by itself, name it in your request.");
  if (leftOut.length > 0) terminal.say(["\nNot moved, or not the same in Codex:", ...leftOut].join("\n"));
  if (dry) return true;

  const answer = await askOr(terminal, "Nothing was written to Codex.", `Write these ${changes.length === 1 ? "" : `${changes.length} `}changes to Codex?`, [{ key: "y", label: "yes, after a backup" }, { key: "n", label: "no" }]);
  if (answer !== "y") {
    terminal.say("Nothing was written to Codex.");
    return false;
  }
  await applyPlan(plan, { home, machine });
  terminal.say(`Done: ${count(changes.length, "file")} in Codex. To take this back: hermitcrab undo`);
  return false;
}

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
