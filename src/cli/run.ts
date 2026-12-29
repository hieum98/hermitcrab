import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Argument, Command, CommanderError, Option } from "commander";
import { lastRun, putBackCutOff, undoLast, wasCutOff } from "../apply/apply.ts";
import { desktop } from "../bridge/desktop.ts";
import { readProjects } from "../connectors/claude-code/projects.ts";
import { UserError, type Contents } from "../core/types.ts";
import { machineFolder, withLock } from "../machine/folder.ts";
import { localStore } from "../stores/local.ts";
import { checkArrived } from "./check.ts";
import { importChats } from "./import.ts";
import { isEmpty, lacksLinks, move } from "./move.ts";
import { KeyFound, type Job } from "./push.ts";
import { sayReport } from "./report.ts";
import { askOr, safe, Stopped } from "./terminal.ts";
import { checkClaude, toClaude } from "./to-claude.ts";
import { wholeChats } from "./whole-chats.ts";
import { count, placeName } from "./words.ts";

/** One possible answer to a question. */
export interface Choice {
  key: string;
  label: string;
  /** Understood, but not listed: there may be hundreds of numbers. */
  quiet?: true;
}

/** Where Hermitcrab talks to the user. */
export interface Terminal {
  /** False when nobody is there to answer, for example in a script. */
  interactive: boolean;
  say(text: string): void;
  /** Returns the key of the choice the user made. The last choice is the safe one, for when they only press Enter. */
  ask(question: string, choices: Choice[]): Promise<string>;
  /** Lets the user write or paste. Ends at an empty line, or at the line `end`. */
  write(question: string, end?: string): Promise<string>;
}

/** Everything a run takes from outside, so that a test can make it up. */
export interface World {
  home: string;
  env: NodeJS.ProcessEnv;
  platform: string;
  now: Date;
  terminal: Terminal;
}

const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
/** What stood behind the command. */
interface Given {
  dryRun?: boolean;
  yes?: boolean;
  ai?: boolean;
  again?: boolean;
  paste?: boolean;
  from?: "claude-code" | "chatgpt";
  to?: "codex" | "claude-app";
  of?: "codex" | "claude-app";
  file?: string;
  export?: string;
}
const READS = "don't let an AI read anything";
const DONE = 0;
const FAILED = 1;
const NEEDS_USER = 2;
const PRIVACY = 3;

/** Runs one command. Returns the exit code: 0 done, 1 error, 2 needs the user, 3 stopped by a privacy check. */
export async function run(args: string[], world: World): Promise<number> {
  // Everything shown passes through one place, so no file can steer the terminal and no key gets through.
  const terminal: Terminal = {
    interactive: world.terminal.interactive,
    say: (text) => world.terminal.say(safe(text)),
    ask: (question, choices) => world.terminal.ask(safe(question), choices.map((c) => ({ ...c, label: safe(c.label) }))),
    write: (question, end) => world.terminal.write(safe(question), end),
  };
  let code = DONE;
  const act = (name: string, does: string, fn: (job: Job, given: Given, args: string[]) => Promise<number>, options: Option[] = [], canWrite = true, usesAi = "") => {
    const command = new Command(name).description(does);
    for (const option of options) command.addOption(option);
    if (canWrite) command.option("--dry-run", "only show what would happen").option("--yes", "take the suggested answers without asking");
    if (usesAi) command.option("--no-ai", usesAi);
    command.action(async () => {
      const given = command.opts<Given>();
      const machine = machineFolder(world.env, world.platform, world.home);
      const yes = given.yes === true;
      const dry = !canWrite || given.dryRun === true || (!terminal.interactive && !yes);
      const job: Job = { home: world.home, homes: (await readProjects(world.home)).homes, machine, store: localStore(join(machine, "store")), terminal, today: world.now.toISOString().slice(0, 10), now: world.now.toISOString(), dry, yes, ai: usesAi !== "" && given.ai !== false, env: world.env, desktop: desktop(world.platform, world.env, world.home) };
      checkFolders(world);
      code = dry ? await look(job, (j) => fn(j, given, command.args)) : await withLock(machine, async () => {
        const finished = await finishCutOff(job);
        // The user wanted that run undone, and now it is. Going on would undo the one before it too.
        return finished && name === "undo" ? DONE : fn(job, given, command.args);
      });
    });
    return command;
  };
  const from = (...ais: string[]) => new Option("--from <ai>", "the AI to collect from").choices(ais);
  const to = () => new Option("--to <ai>", "the AI to bring it to").choices(["codex", "claude-app"]).makeOptionMandatory();
  const file = () => new Option("--file <path>", "for claude-app: only write the message to a file");

  const program = new Command("hermitcrab").description("Move your AI setup and memory from one AI to another.").version(version);
  const done = async (waits: Promise<boolean>) => ((await waits) ? NEEDS_USER : DONE);
  /** With an empty store, there can still be projects without an AGENTS.md. */
  const hasNothing = async (job: Job, contents: Contents, { to: ai }: Given) => isEmpty(contents) && !(ai === "codex" && (await lacksLinks(job)));
  /** Brings what's saved to an AI. */
  const pull = async (job: Job, contents: Contents, { to: ai, file: path }: Given): Promise<number> => {
    if (contents.clashes.length > 0 || contents.factClashes) {
      terminal.say("Two computers changed the same things in your store. Nothing was written. Choose between them first with: hermitcrab push");
      return NEEDS_USER;
    }
    if (ai === "codex") return done(move(job, { to: "codex" }, contents));
    return sayReport(terminal, [await toClaude(job, contents, { ...(path && { file: resolve(path) }) })]) ? NEEDS_USER : DONE;
  };
  program.addCommand(act("port", "collect from one AI, save, and bring it to another", async (job, given) => {
    if (given.from === "chatgpt") return portChats(job, given);
    if (given.to === "codex") return done(move(job, { from: "claude-code", to: "codex" }));
    const before = await job.store.read();
    const waits = await move(job, { from: "claude-code" });
    const contents = await job.store.read();
    if (waits) return NEEDS_USER;
    return sayReport(terminal, [await toClaude(job, contents, { before })]) ? NEEDS_USER : DONE;
  }, [from("claude-code", "chatgpt").makeOptionMandatory(), to()], true, READS));
  const portChats = async (job: Job, given: Given): Promise<number> => {
    const got = await importChats(job, {});
    if (!got.contents) return sayReport(terminal, [got]) ? NEEDS_USER : DONE;
    if (given.to === "claude-app") return sayReport(terminal, [got, await toClaude(job, got.contents, { ...(got.before && { before: got.before }) })]) ? NEEDS_USER : DONE;
    const waits = sayReport(terminal, [got]);
    return (await hasNothing(job, got.contents, given)) ? DONE : Math.max(waits ? NEEDS_USER : DONE, await pull(job, got.contents, given));
  };
  program.addCommand(act("push", "collect what's new and save what you accept", (job) => done(move(job, { from: "claude-code" })), [from("claude-code").default("claude-code")]));
  program.addCommand(act("pull", "bring what's saved to an AI", async (job, given) => {
    const contents = await job.store.read();
    if (!(await hasNothing(job, contents, given))) return pull(job, contents, given);
    terminal.say("Your store is empty, so there's nothing to write. Run this first: hermitcrab push");
    return NEEDS_USER;
  }, [to(), file()], true, READS));
  program.addCommand(act("check", "look what arrived in an AI, and for lines that don't fit it", async (job, { again, of }) => {
    const contents = await job.store.read();
    if (of === "claude-app") {
      const part = await checkClaude(job, contents);
      if (!part) terminal.say("Nothing was sent to Claude yet, so there's nothing to check. Run this first: hermitcrab pull --to claude-app");
      return !part || sayReport(terminal, [part]) ? NEEDS_USER : DONE;
    }
    const checked = await checkArrived(job, contents);
    if (!checked) {
      if (again && (await lacksLinks(job, true))) return done(move(job, { to: "codex", onlyFit: true, again }, contents));
      terminal.say("Nothing was written to Codex yet, so there's nothing to check. Run this first: hermitcrab port --from claude-code --to codex");
      return NEEDS_USER;
    }
    terminal.say([checked.summary, ...[...checked.problems, ...checked.notes].filter((line) => line !== checked.summary).map((line) => `- ${line}`)].join("\n"));
    if (contents.clashes.length > 0 || contents.factClashes) {
      terminal.say("Two computers changed the same things in your store, so nobody looked for lines that don't fit. Choose between them first with: hermitcrab push");
      return NEEDS_USER;
    }
    const waits = await move(job, { to: "codex", onlyFit: true, again: again === true }, contents);
    return checked.ran && checked.problems.length === 0 && !waits ? DONE : NEEDS_USER;
  }, [new Option("--of <ai>", "the AI to look at").choices(["codex", "claude-app"]).default("codex"), new Option("--again", "bring back the lines you decided about earlier")], true, READS));
  program.addCommand(act("status", "show what changed, and write nothing", async (job) => {
    await move(job, { from: "claude-code" });
    const contents = await job.store.read();
    if (!isEmpty(contents) && contents.clashes.length === 0 && !contents.factClashes) await move(job, { to: "codex", isListed: true }, contents);
    return DONE;
  }, [], false));
  program.addCommand(act("import", "find facts about you in your chats, and save what you accept", async (job, { paste, again }, [, path]) => {
    const got = await importChats(job, { ...(paste && { paste }), ...(again && { again }), ...(path && { file: resolve(path) }) });
    return sayReport(terminal, [got], got.before ? ["To bring them along: hermitcrab pull --to claude-app, or --to codex"] : []) ? NEEDS_USER : DONE;
  }, [new Option("--paste", "paste a list of what the AI remembers about you"), new Option("--again", "read chats that were settled before once more")], true, READS)
    .addArgument(new Argument("<ai>", "where the chats come from").choices(["chatgpt"])).argument("[file]", "the export, if it isn't in your Downloads folder"));
  program.addCommand(act("chats", "bring whole chats from ChatGPT to Claude, as files", (job, { file: folder, export: path }, words) => done(wholeChats(job, words, { ...(folder && { file: resolve(folder) }), ...(path && { export: resolve(path) }) })), [new Option("--file <folder>", "only write the files, into this folder"), new Option("--export <file>", "the export, if it isn't in your Downloads folder")])
    .argument("[words...]", "words from the title"));
  program.addCommand(act("undo", "take back the last pull", undo));
  program.action(() => program.outputHelp());

  // Neither help nor a mistake in a command ends the program: the exit code is this function's.
  for (const command of [program, ...program.commands]) command.exitOverride().configureOutput({ writeOut: (text) => terminal.say(text.trimEnd()), writeErr: (text) => terminal.say(text.trimEnd()) });
  try {
    await program.parseAsync(args, { from: "user" });
    return code;
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode === 0 ? DONE : FAILED;
    if (error instanceof Stopped) {
      terminal.say(`\n${error.message}`);
      return NEEDS_USER;
    }
    if (error instanceof KeyFound) {
      terminal.say(error.message);
      return PRIVACY;
    }
    // Only our own errors are known not to hold anything from a file.
    terminal.say(error instanceof UserError ? error.message : `Something went wrong in Hermitcrab itself (${(error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name ?? "unknown"}). Run the same command again. If it stays, please report it.`);
    return FAILED;
  }
}

/** A run that only looks. It doesn't take the lock or put anything back, since that would write. */
async function look(job: Job, fn: (job: Job) => Promise<number>): Promise<number> {
  const cut = await wasCutOff(job);
  if (cut) job.terminal.say("An earlier run was cut off while it wrote to Codex. The next run in a terminal puts those files back first.");
  const code = await fn(job);
  if (code === NEEDS_USER) job.terminal.say("\nNothing was saved or written. Run this in a terminal, without --dry-run, to decide.");
  return cut && code === DONE ? NEEDS_USER : code;
}

const names = (files: string[], job: Job) => files.map((path) => placeName(path, job)).join(", ");

const STUCK = "These couldn't be taken back, because the folder can't be reached or written now. If you don't want the link, delete it yourself:";

async function finishCutOff(job: Job): Promise<boolean> {
  if (!(await wasCutOff(job))) return false;
  const { restored, skipped, stuck = [] } = await putBackCutOff(job);
  job.terminal.say(`An earlier run was cut off. Hermitcrab put back what it had written so far${restored.length > 0 ? `: ${names(restored, job)}` : ""}.`);
  if (skipped.length > 0) job.terminal.say(`These changed since, or were only just made when it was cut off, so they were left as they are now. They may still hold what that run wrote: ${names(skipped, job)}.`);
  if (stuck.length > 0) job.terminal.say(`${STUCK} ${names(stuck, job)}.`);
  return true;
}

/** This version only knows the usual folders. Reading others by mistake would look as if everything was removed. */
function checkFolders({ env, home }: World): void {
  for (const [name, usual] of [["CLAUDE_CONFIG_DIR", ".claude"], ["CODEX_HOME", ".codex"]] as const) {
    const set = env[name];
    if (set && resolve(set) !== join(home, usual)) throw new UserError("failed", `${name} points to another folder than ~/${usual}. This version of Hermitcrab only works with the usual one. Nothing was changed.`);
  }
}

async function undo(job: Job): Promise<number> {
  const { terminal, dry } = job;
  const last = await lastRun(job);
  if (!last) {
    terminal.say("There's nothing to undo.");
    return DONE;
  }
  terminal.say([`The last pull was on ${new Date(last.time).toLocaleDateString("sv")}.`, "Undoing it would:", ...last.files.map(({ path, isNew }) => `  ${isNew ? "delete  " : "put back"}  ${placeName(path, job)}`)].join("\n"));
  if (dry) return NEEDS_USER;
  if (!job.yes && (await askOr(terminal, "Nothing was put back.", `Put back everything as it was before (${count(last.files.length, "file")})?`, [{ key: "y", label: "yes" }, { key: "n", label: "no" }])) !== "y") {
    terminal.say("Nothing was changed.");
    return DONE;
  }
  const { restored, skipped, stuck = [] } = (await undoLast(job)) ?? { restored: [], skipped: [] };
  terminal.say(`Done: ${count(restored.length, "file")} as before. Your store stays as it is.`);
  if (skipped.length > 0) terminal.say(["These changed since then, so they were left alone:", ...skipped.map((path) => `  ${placeName(path, job)}`)].join("\n"));
  if (stuck.length > 0) terminal.say([STUCK, ...stuck.map((path) => `  ${placeName(path, job)}`)].join("\n"));
  return DONE;
}
