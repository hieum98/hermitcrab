import { readWritten } from "../apply/apply.ts";
import { whatLoaded, type Loaded } from "../connectors/codex/loaded.ts";
import { planCodex } from "../connectors/codex/plan.ts";
import { applyFixes } from "../core/fixes.ts";
import type { Contents, Written } from "../core/types.ts";
import type { Job } from "./push.ts";
import { count, oneLine } from "./words.ts";

/** What the check found, as lines for the report. */
export interface Checked {
  /** One line that says what's loaded, or why nobody knows. */
  summary: string;
  ran: boolean;
  /** What the user has to do something about. */
  problems: string[];
  notes: string[];
}

/** Asks Codex what it loaded. Null when nothing was ever written for it. */
export async function checkArrived(job: Job, contents: Contents): Promise<Checked | null> {
  const written = await readWritten(job.machine);
  if (Object.keys(written).length === 0) return null;
  const given = applyFixes(contents, "codex");
  const got = await whatLoaded(job.home, job.env, given, written);
  if (got === null) return { summary: "Codex isn't installed here, so nobody checked what it loads.", ran: false, problems: [], notes: [] };
  if (typeof got === "string") return { summary: got, ran: false, problems: [got], notes: [] };
  return {
    summary: say(got), ran: true,
    problems: [...got.problems.map(({ item, reason }) => oneLine(`${item}: ${reason}`)), ...(await stillToWrite(job, contents, given, written))],
    notes: got.unseen.map((item) => oneLine(`${item}: Written, but Codex doesn't show whether it loaded.`)),
  };
}

/** What a pull would still change: your store went on since, or a file in Codex was taken away. */
async function stillToWrite(job: Job, contents: Contents, given: Pick<Contents, "setup" | "facts">, written: Written): Promise<string[]> {
  const { changes } = await planCodex({ files: given.setup, keys: contents.keys, leftOut: [] }, job.home, written, given.facts);
  if (changes.length === 0) return [];
  return [`Codex doesn't have everything that's in your store. ${count(changes.length, "file")} would change: ${changes.slice(0, 5).map(({ path }) => `~/${oneLine(path)}`).join(", ")}${changes.length > 5 ? ", ..." : ""}. To bring it: hermitcrab pull --to codex`];
}

function say({ rules, skills, servers, facts, unseen }: Loaded): string {
  const parts = [[rules, "rule"], [skills, "skill"], [servers, "server"], [facts, "fact"]].filter(([n]) => Number(n) > 0).map(([n, name]) => count(Number(n), String(name)));
  if (parts.length === 0 && unseen.length > 0) return "Codex doesn't show whether it loaded these.";
  return parts.length === 0 ? "Codex loaded none of what was written." : `Codex loaded ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}.`;
}
