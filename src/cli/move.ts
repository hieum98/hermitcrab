import { applyPlan, readWritten } from "../apply/apply.ts";
import { planCodex } from "../connectors/codex/plan.ts";
import type { Contents, LeftOut, Plan } from "../core/types.ts";
import { noteWithKey } from "../guard/scanner.ts";
import type { Agreed } from "../machine/state.ts";
import { checkArrived, type Checked } from "./check.ts";
import { keysOf, printOf, showPlan } from "./pull.ts";
import { gather, type Gathered, type Job } from "./push.ts";
import { review, showList, type Answers, type Draft } from "./review.ts";
import { askOr } from "./terminal.ts";
import { count, reasons } from "./words.ts";

/** Nothing was ever saved. A store that was emptied since still has things to take out of an AI. */
export const isEmpty = ({ setup, facts, version }: Contents): boolean => setup.size === 0 && facts.length === 0 && version.general.length === 0 && version.personal.length === 0;

const CLOSE = "Nothing was saved or written.";
const KEY = "That looks like it holds a key, so it wasn't taken. Write it without the key.";

interface Move extends Draft {
  contents: Contents;
  agreed: Agreed | null;
  plan: Plan | null;
  saved: { setup: number; facts: number; changed: number };
}

/** Collects, saves, writes to Codex, or all of it: everything on one list, one yes, and a report. Returns whether something waits for the user. */
export async function move(job: Job, { from, to }: { from?: "claude-code"; to?: "codex" }, stored?: Contents): Promise<boolean> {
  const { home, machine, terminal, dry } = job;
  const gathered = from ? await gather(job) : undefined;
  if (gathered === null) {
    terminal.say("Two computers changed the same things in your store, and only you can choose. Nothing was saved or written. Run this without --yes.");
    return true;
  }
  for (const note of gathered?.notes ?? []) terminal.say(note);
  const waiting: string[] = [];
  const settled = await settle(gathered, job, waiting);

  const make = async (answers: Answers): Promise<Move> => {
    const got = await gathered?.draft(settled, answers);
    const contents = got?.contents ?? (stored as Contents);
    const plan = to && !isEmpty(contents) ? await planCodex({ files: contents.setup, keys: contents.keys, leftOut: [] }, home, await readWritten(machine), contents.facts) : null;
    const decisions = got?.decisions ?? [];
    const writes = plan !== null && plan.changes.length > 0;
    return {
      decisions, contents, plan, agreed: got?.agreed ?? null, saved: got?.saved ?? { setup: 0, facts: 0, changed: 0 },
      print: plan ? printOf(plan) : "none",
      question: decisions.length > 0 ? `Save ${writes ? "this, and write it to Codex" : "all of this"}? To change a line, type its number.` : `Write these ${count(plan?.changes.length ?? 0, "change")} to Codex?`.replace("these 1 change", "this change"),
      canSaveOnly: writes && decisions.length > 0,
      show: () => {},
    };
  };

  // What's shown is worked out before it's shown, so that nothing is said out of order.
  const shown = async (answers: Answers): Promise<Move> => {
    const draft = await make(answers);
    const lines: string[] = [];
    if (to && !draft.plan) lines.push("Your store is empty, so nothing is written to Codex.");
    if (draft.plan) await sayPlan(draft.plan, draft.contents, from ? "" : "- What was left out while collecting: see hermitcrab status", { ...job, terminal: { ...terminal, say: (text) => void lines.push(text) } });
    return { ...draft, show: () => lines.forEach((line) => terminal.say(line)) };
  };

  const first = await shown(new Map());
  const open = (gathered?.open ?? false) || (first.plan?.changes.length ?? 0) > 0;
  const missed = reasons(gathered?.leftOut ?? []);
  const sayMissed = () => missed.length > 0 && terminal.say(["\nNot moved:", ...missed].join("\n"));
  if (dry || (first.decisions.length === 0 && (first.plan?.changes.length ?? 0) === 0)) {
    showList(first.decisions, new Map(), terminal);
    sayMissed();
    first.show();
    if (!dry && gathered && first.agreed) {
      const wrote = await gathered.save(first.contents, first.agreed);
      if (wrote) terminal.say("\nSaved to your store on this computer.");
      else if (gathered.open) terminal.say("\nNothing was saved.");
    }
    return dry ? open : waiting.length > 0;
  }

  sayMissed();
  const { draft, key } = await review(shown, terminal, async (words) => ((await noteWithKey(words)) ? KEY : null), job.yes);
  if (key === "n") {
    terminal.say(from ? CLOSE : "Nothing was written to Codex.");
    return false;
  }
  const wrote = gathered && draft.agreed ? await gathered.save(draft.contents, draft.agreed) : false;
  if (wrote) terminal.say("\nSaved to your store on this computer.");
  else if (gathered?.open) terminal.say("\nNothing was saved.");
  const plan = key === "y" && draft.plan && draft.plan.changes.length > 0 ? draft.plan : null;
  if (plan) await applyPlan(plan, { home, machine });
  else if (draft.canSaveOnly) terminal.say("Nothing was written to Codex.");
  const checked = plan ? await checkArrived(job, draft.contents) : null;
  if (wrote || plan) report(job, draft, { wrote, plan, checked, waiting, leftOut: [...(gathered?.leftOut ?? []), ...(plan?.leftOut ?? [])] });
  return waiting.length > 0 || (checked?.problems.length ?? 0) > 0;
}

/** Asks what has no good suggestion, before the list. */
async function settle(gathered: Gathered | undefined, { terminal, dry, yes }: Job, waiting: string[]): Promise<string[]> {
  const settled: string[] = [];
  for (const question of gathered?.questions ?? []) {
    const shown = question.show();
    if (dry || yes) {
      terminal.say(`\nFor you to decide:\n${shown.map((line) => `  ${line}`).join("\n")}`);
      waiting.push(`${question.text} ${shown.join("  ")}`);
      settled.push(question.choices.at(-1)?.key ?? "");
      continue;
    }
    terminal.say(`\n${shown.join("\n")}`);
    const key = await askOr(terminal, CLOSE, question.text, question.choices);
    question.answer(key);
    settled.push(key);
  }
  return settled;
}

async function sayPlan(plan: Plan, contents: Contents, hint: string, job: Job): Promise<void> {
  const leftOut = [...reasons(plan.leftOut), ...(hint ? [hint] : [])];
  if (plan.changes.length === 0) job.terminal.say("Codex: nothing has changed, so nothing is written.");
  else await showPlan(plan, contents, job);
  if (leftOut.length > 0) job.terminal.say(["\nNot moved, or not the same in Codex:", ...leftOut].join("\n"));
}

/** What came of the run, in a few lines. */
function report({ terminal, env }: Job, { contents, saved }: Move, { wrote, plan, checked, waiting, leftOut }: { wrote: boolean; plan: Plan | null; checked: Checked | null; waiting: string[]; leftOut: LeftOut[] }): void {
  const parts = [saved.setup > 0 ? count(saved.setup, "part of your setup", "parts of your setup") : "", saved.facts > 0 ? count(saved.facts, "fact") : "", saved.changed > 0 ? count(saved.changed, "change") : ""].filter(Boolean);
  const needs = [
    ...(checked?.problems ?? []),
    ...(plan && !checked?.ran ? keysOf(plan, contents).filter((key) => !env[key.name]).map((key) => `Set ${key.name} in the shell that starts Codex. The server ${key.usedBy} needs it.`) : []),
    ...waiting,
  ];
  const lost = reasons(leftOut).length;
  terminal.say([
    "\nReport",
    ...(wrote ? [`  Moved:             ${parts.join(", ") || "your choices"}, saved in your store`] : []),
    ...(plan ? [`  Written to Codex:  ${count(plan.changes.length, "file")}`] : []),
    ...(checked ? [`  ${checked.ran ? "Checked:    " : "Not checked:"}       ${checked.summary}`, ...checked.notes.map((note) => `    - ${note}`)] : []),
    ...(lost > 0 ? [`  Not moved:         ${count(lost, "thing")}, listed above`] : []),
    needs.length > 0 ? `  Needs you:\n${needs.map((need) => `    - ${need}`).join("\n")}` : "  Needs you:         nothing",
    ...(plan ? ["  To take back what was written: hermitcrab undo"] : []),
  ].join("\n"));
}
