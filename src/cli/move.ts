import { applyPlan, readWritten } from "../apply/apply.ts";
import { planLinks } from "../connectors/codex/links.ts";
import { planCodex } from "../connectors/codex/plan.ts";
import type { Change, Contents, LeftOut, Plan } from "../core/types.ts";
import { noteWithKey } from "../guard/scanner.ts";
import { readRefused, writeRefused } from "../machine/refused.ts";
import type { Agreed } from "../machine/state.ts";
import { checkArrived, type Checked } from "./check.ts";
import { fitter, type Fitter, type Fitted } from "./fit.ts";
import { keysOf, printOf, showPlan } from "./pull.ts";
import { gather, type Gathered, type Job } from "./push.ts";
import { answerOf, review, showList, type Answers, type Decision, type Draft } from "./review.ts";
import { askOr } from "./terminal.ts";
import { count, placeName, reasons } from "./words.ts";

/** Nothing was ever saved. A store that was emptied since still has things to take out of an AI. */
export const isEmpty = ({ setup, facts, version }: Contents): boolean => setup.size === 0 && facts.length === 0 && version.general.length === 0 && version.personal.length === 0;

const CLOSE = "Nothing was saved or written.";
const HOLDS_KEY = "That looks like it holds a key, so it wasn't taken. Write it without the key.";
export const refuse = async (words: string) => ((await noteWithKey(words)) ? HOLDS_KEY : null);

interface Move extends Draft {
  contents: Contents;
  given: Fitted["given"];
  agreed: Agreed | null;
  plan: Plan | null;
  saved: Saved;
  changed: string[];
  /** Lines that don't fit, left for the next time. */
  open: number;
  /** Links the user doesn't want. */
  refused: string[];
}
interface Saved {
  setup: number;
  facts: number;
  changed: number;
}

export interface What {
  from?: "claude-code";
  to?: "codex";
  /** Only look at lines that don't fit, and bring nothing else up. */
  onlyFit?: boolean;
  /** Bring back what the user decided about such lines earlier. */
  again?: boolean;
  /** The user has just seen what stays behind. */
  isListed?: boolean;
}

/** What a run did, for the report. */
interface Outcome {
  contents: Contents;
  wrote: boolean;
  plans: Plan[];
  saved: Saved;
  /** Lines that Codex got in other words. */
  changed: number;
  checked: Checked | null;
  /** What came of Codex's own reading. */
  read: string | null;
  waiting: string[];
  leftOut: LeftOut[];
  /** How many projects got a link, and how many couldn't. */
  links: number;
  missed: number;
}

/** Collects, saves, writes to Codex, or all of it: everything on one list, one yes, and a report. Returns whether something waits for the user. */
export async function move(job: Job, { from, to, onlyFit = false, again = false, isListed = from !== undefined }: What, stored?: Contents): Promise<boolean> {
  const { terminal, dry } = job;
  const gathered = from ? await gather(job) : undefined;
  if (gathered === null) {
    terminal.say("Two computers changed the same things in your store, and only you can choose. Nothing was saved or written. Run this without --yes.");
    return true;
  }
  for (const note of gathered?.notes ?? []) terminal.say(note);
  const waiting: string[] = [];
  const settled = await settle(gathered, job, waiting);
  const fit = to ? fitter(job, again) : null;
  // A check brings up nothing new of its own.
  const links = to && (!onlyFit || again) ? await linker(job, again) : null;

  const make = async (answers: Answers): Promise<Move> => {
    const got = await gathered?.draft(settled, answers);
    const collected = got?.contents ?? (stored as Contents);
    const fitted = fit && (!isEmpty(collected) || (links?.changes.length ?? 0) > 0) ? await fit.fit(collected, answers) : null;
    const contents = fitted?.contents ?? collected;
    const given = fitted?.given ?? contents;
    return { ...(await draftOf(job, fitted !== null, contents, given, [...(got?.decisions ?? []), ...(fitted?.decisions ?? []), ...(links?.decisions ?? [])], links?.taken(answers), isListed ? "" : "- What was left out while collecting: see hermitcrab status")), agreed: got?.agreed ?? null, saved: got?.saved ?? NONE, changed: fitted?.changed ?? [], open: fitted?.open ?? 0, refused: links?.refused(answers) ?? [] };
  };

  const first = await make(new Map());
  const changes = first.plan?.changes.length ?? 0;
  // A line that nobody can suggest anything for is only named, unless there's more to decide.
  const isQuiet = first.decisions.every((d) => d.suggested === "s");
  const isOpen = (gathered?.open ?? false) || (changes > 0 && !onlyFit) || !isQuiet;
  const missed = reasons(gathered?.leftOut ?? []);
  const sayMissed = () => missed.length > 0 && terminal.say(["\nNot moved:", ...missed].join("\n"));
  const outcome: Outcome = { contents: first.contents, wrote: false, plans: [], saved: NONE, changed: 0, checked: null, read: null, waiting, leftOut: [], links: 0, missed: 0 };

  if (dry || (onlyFit ? isQuiet : (isQuiet && changes === 0))) {
    if (!onlyFit || first.decisions.length > 0) {
      showList(first.decisions, new Map(), terminal);
      sayMissed();
      first.show();
    }
    if (!dry && gathered && first.agreed) {
      if (await gathered.save(first.contents, first.agreed)) terminal.say("\nSaved to your store on this computer.");
      else if (gathered.open) terminal.say("\nNothing was saved.");
    }
    if (dry) return isOpen;
  } else {
    sayMissed();
    const { draft, key } = await review(make, terminal, refuse, job.yes, new Map(), first);
    if (key === "n") {
      terminal.say(from ? CLOSE : "Nothing was written to Codex.");
      return false;
    }
    outcome.contents = draft.contents;
    outcome.saved = draft.saved;
    outcome.leftOut = gathered?.leftOut ?? [];
    outcome.wrote = gathered && draft.agreed ? await gathered.save(draft.contents, draft.agreed) : await saveFixes(job, draft.contents);
    if (outcome.wrote) terminal.say("\nSaved to your store on this computer.");
    else if (gathered?.open) terminal.say("\nNothing was saved.");
    if (links) await writeRefused(job.machine, draft.refused);
    if (key === "y") await write(job, draft, outcome);
    else terminal.say("Nothing was written to Codex.");
    if (key === "y" && draft.open > 0) waiting.push(waits(draft.open));
  }

  if (fit && job.ai && !isEmpty(outcome.contents)) {
    const since = await fit.openSince(await givenOf(fit, outcome.contents));
    if (onlyFit ? since !== 0 || again : outcome.plans.length > 0 && since === null) await secondLook(job, fit, outcome);
    else if (onlyFit) outcome.read = "Codex read this text before, and nothing is open.";
    else if (since) {
      waiting.push(waits(since));
      if (!outcome.wrote && outcome.plans.length === 0) terminal.say(waits(since));
    }
  }
  if (outcome.plans.length > 0) outcome.checked = await checkArrived(job, outcome.contents);
  if (outcome.wrote || outcome.plans.length > 0 || outcome.missed > 0) report(job, outcome);
  else if (outcome.read && onlyFit) terminal.say(outcome.read);
  return waiting.length > 0 || (outcome.checked?.problems.length ?? 0) > 0;
}

const waits = (n: number) => `${count(n, "line")} ${n === 1 ? "doesn't" : "don't"} fit Codex and ${n === 1 ? "waits" : "wait"} for your choice: hermitcrab check`;
const NONE: Saved = { setup: 0, facts: 0, changed: 0 };
const givenOf = async (fit: Fitter, contents: Contents) => (await fit.fit(contents, new Map(), [])).given;

/** What would be written for these contents, and how to show and ask for it. What's shown is worked out first, so that nothing is said out of order. */
async function draftOf(job: Job, toCodex: boolean, contents: Contents, given: Fitted["given"], decisions: Draft["decisions"], links: Pick<Plan, "changes" | "leftOut"> | undefined, hint: string) {
  const plan = toCodex ? await planCodex({ files: given.setup, keys: contents.keys, leftOut: [] }, job.home, await readWritten(job.machine), given.facts) : null;
  plan?.changes.push(...(links?.changes ?? []));
  plan?.leftOut.push(...(links?.leftOut ?? []));
  const writes = plan !== null && plan.changes.length > 0;
  const lines: string[] = [];
  const quietly: Job = { ...job, terminal: { ...job.terminal, say: (text) => void lines.push(text) } };
  if (plan) await sayPlan(plan, contents, hint, quietly);
  else if (isEmpty(contents)) lines.push("Your store is empty, so nothing is written to Codex.");
  return {
    decisions, contents, given, plan,
    print: plan ? printOf(plan) : "none",
    question: decisions.length > 0 ? `Save ${writes ? "this, and write it to Codex" : "all of this"}? To change a line, type its number.` : `Write these ${count(plan?.changes.length ?? 0, "change")} to Codex?`.replace("these 1 change", "this change"),
    canSaveOnly: writes && decisions.length > 0,
    show: () => lines.forEach((line) => job.terminal.say(line)),
  };
}

async function write(job: Job, { plan, changed }: Pick<Move, "plan" | "changed">, outcome: Outcome): Promise<void> {
  if (!plan || plan.changes.length === 0) return;
  // Only what really gets written counts: a file the user edited stays as it is.
  outcome.changed += changed.filter((place) => plan.changes.some(({ path }) => path.startsWith(targetOf(place)) || (place.startsWith("fact:") && path.startsWith(".agents/skills/about-")))).length;
  const { run, missed } = await applyPlan(plan, { home: job.home, machine: job.machine });
  const never = missed.filter(({ canPass }) => !canPass).map(({ path }) => path);
  if (never.length > 0) await writeRefused(job.machine, [...(await readRefused(job.machine)), ...never]);
  outcome.waiting.push(...missed.map(({ path, code, canPass }) => `${placeName(path, job)}: ${canPass ? `the link couldn't be made this time (${code}), so Codex gets no instructions for that project yet. The next run offers it again.` : "this folder can't hold a link, so Codex gets no instructions for that project. To try once more: hermitcrab check --again"}`));
  outcome.missed += missed.length;
  outcome.links += plan.changes.filter(({ link }) => link !== undefined).length - missed.length;
  if (run) outcome.plans.push(plan);
  outcome.leftOut = [...outcome.leftOut, ...plan.leftOut];
}

/** The links that projects lack, as lines of the one list. */
async function linker(job: Job, again: boolean) {
  const before = await readRefused(job.machine);
  const { changes, leftOut, limits } = await planLinks(job.home, await readWritten(job.machine), before, again);
  const decisionFor = (change: Change): Decision => ({
    id: `link ${change.path}`, group: "Projects without an AGENTS.md", name: placeName(change.path, job), lines: [`would be a link to ${change.link}`],
    question: `Make ${placeName(change.path, job)}, a link to ${change.link}?`, suggested: "y",
    choices: [{ key: "y", label: "yes" }, { key: "l", label: "no, and never ask again" }, { key: "s", label: "ask me next time" }],
    all: { question: `Make AGENTS.md in all of these projects (${changes.length})?`, choices: [{ key: "a", label: "make all" }, { key: "c", label: "choose one by one" }, { key: "s", label: "ask me next time" }] },
  });
  const list = changes.map((change) => ({ change, decision: decisionFor(change) }));
  const answered = (answers: Answers, key: string) => list.filter(({ decision }) => answerOf(answers, decision).key === key).map(({ change }) => change);
  return {
    changes, decisions: list.map(({ decision }) => decision),
    taken: (answers: Answers) => {
      const wanted = answered(answers, "y");
      return { changes: wanted, leftOut: [...leftOut, ...wanted.flatMap(({ path }) => limits.get(path) ?? [])] };
    },
    refused: (answers: Answers) => [...before.filter((path) => !changes.some((change) => change.path === path)), ...answered(answers, "l").map(({ path }) => path)],
  };
}

/** Whether a project lacks its link, also when nothing else is there to bring to Codex. */
export const lacksLinks = async (job: Job, again = false): Promise<boolean> => (await linker(job, again)).changes.length > 0;

/** Where in Codex a part of the setup goes. */
function targetOf(place: string): string {
  const [folder, name = ""] = place.replace(/\.md$/, "").split("/");
  return folder === "skills" || folder === "commands" ? `.agents/skills/${name}` : folder === "subagents" ? `.codex/agents/${name}.toml` : ".codex/AGENTS.md";
}

/** Saves what the user decided about lines that don't fit. Returns whether that was new. */
async function saveFixes(job: Job, contents: Contents): Promise<boolean> {
  const now = await job.store.read();
  const sorted = (fixes: Contents["fixes"]) => JSON.stringify((fixes ?? []).map((fix) => [fix.place, fix.line, fix.to]).sort());
  if (sorted(now.fixes) === sorted(contents.fixes)) return false;
  await job.store.write(contents, now.version);
  return true;
}

/** Codex itself reads what it was given. What it finds is a second, short list. */
async function secondLook(job: Job, fit: Fitter, outcome: Outcome): Promise<void> {
  const { terminal } = job;
  terminal.say("\nCodex is reading its new instructions. That can take a minute or two.");
  const found = await fit.read(outcome.contents);
  if (typeof found === "string") {
    outcome.read = found;
    return;
  }
  outcome.read = found.length === 0 ? "Codex read them, and named no line it can't follow." : `Codex named ${count(found.length, "line")} it can't follow as written.`;
  let open = found.length;
  if (found.length > 0 && job.yes) outcome.waiting.push(`Codex named ${count(found.length, "line")} it can't follow as written. To choose what it gets instead: hermitcrab check`);
  if (found.length > 0 && !job.yes) {
    const make = async (answers: Answers): Promise<Move> => {
      const fitted = await fit.fit(outcome.contents, answers, found);
      return { ...(await draftOf(job, true, fitted.contents, fitted.given, fitted.decisions, undefined, "")), agreed: null, saved: NONE, changed: fitted.changed, open: fitted.open, refused: [] };
    };
    const stopped = outcome.plans.length > 0 ? "What was saved and written before this list stays. To take back what was written: hermitcrab undo" : outcome.wrote ? "What was saved before this list stays." : CLOSE;
    const { draft, key } = await review(make, terminal, refuse, false, new Map(), undefined, stopped);
    if (key !== "n") {
      outcome.contents = draft.contents;
      outcome.wrote = (await saveFixes(job, draft.contents)) || outcome.wrote;
      if (key === "y") await write(job, draft, outcome);
      open = draft.open;
    }
    if (open > 0) outcome.waiting.push(waits(open));
  }
  await fit.remember(await givenOf(fit, outcome.contents), open);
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
function report({ terminal, env }: Job, { contents, saved, wrote, plans, checked, read, changed, waiting, leftOut, links }: Outcome): void {
  const parts = [saved.setup > 0 ? count(saved.setup, "part of your setup", "parts of your setup") : "", saved.facts > 0 ? count(saved.facts, "fact") : "", saved.changed > 0 ? count(saved.changed, "change") : ""].filter(Boolean);
  const unset = checked?.ran ? [] : plans.flatMap((plan) => keysOf(plan, contents)).filter((key) => !env[key.name]);
  const needs = [...new Set([...(checked?.problems ?? []), ...unset.map((key) => `Set ${key.name} in the shell that starts Codex. The server ${key.usedBy} needs it.`), ...waiting])];
  const lost = reasons(leftOut).length;
  const files = new Set(plans.flatMap((plan) => plan.changes.filter((change) => change.link === undefined).map((change) => change.path))).size;
  const line = (name: string, text: string) => `  ${`${name}:`.padEnd(19)}${text}`;
  terminal.say([
    "\nReport",
    ...(wrote ? [line("Moved", `${parts.join(", ") || "your choices"}, saved in your store`)] : []),
    ...(files > 0 ? [line("Written to Codex", count(files, "file"))] : []),
    ...(links > 0 ? [line("Projects", `${links} got an AGENTS.md, as a link to their CLAUDE.md`)] : []),
    ...(changed > 0 ? [line("Changed for Codex", `${count(changed, "line")}. Claude Code keeps its own.`)] : []),
    ...(checked ? [line(checked.ran ? "Checked" : "Not checked", checked.summary), ...checked.notes.map((note) => `    - ${note}`)] : []),
    ...(read ? [line("Read by Codex", read)] : []),
    ...(lost > 0 ? [line("Not moved", `${count(lost, "thing")} left here or not the same in Codex, listed above`)] : []),
    needs.length > 0 ? `  Needs you:\n${needs.map((need) => `    - ${need}`).join("\n")}` : line("Needs you", "nothing"),
    ...(plans.length > 0 ? [`  To take back what was written: hermitcrab undo${plans.length > 1 ? ", twice" : ""}`] : []),
  ].join("\n"));
}
