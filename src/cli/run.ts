import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Argument, Command, CommanderError, Option } from "commander";
import { lastRun, putBackCutOff, undoLast, wasCutOff } from "../apply/apply.ts";
import { UserError } from "../core/types.ts";
import { machineFolder, withLock } from "../machine/folder.ts";
import { localStore } from "../stores/local.ts";
import { checkArrived } from "./check.ts";
import { importChats } from "./import.ts";
import { isEmpty, move } from "./move.ts";
import { KeyFound, type Job } from "./push.ts";
import { askOr, safe, Stopped } from "./terminal.ts";
import { count, oneLine } from "./words.ts";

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
  /** Lets the user write or paste. Ends at an empty line. */
  write(question: string): Promise<string>;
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
}
const CODEX_READS = "don't let Codex itself read what it gets";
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
    write: (question) => world.terminal.write(safe(question)),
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
      const job: Job = { home: world.home, machine, store: localStore(join(machine, "store")), terminal, today: world.now.toISOString().slice(0, 10), dry, yes, ai: usesAi !== "" && given.ai !== false, env: world.env };
      checkFolders(world);
      code = dry ? await look(job, (j) => fn(j, given, command.args)) : await withLock(machine, async () => {
        const finished = await finishCutOff(job);
        // The user wanted that run undone, and now it is. Going on would undo the one before it too.
        return finished && name === "undo" ? DONE : fn(job, given, command.args);
      });
    });
    return command;
  };
  const from = () => new Option("--from <ai>", "the AI to collect from").choices(["claude-code"]);
  const to = () => new Option("--to <ai>", "the AI to write to").choices(["codex"]).makeOptionMandatory();

  const program = new Command("hermitcrab").description("Move your AI setup and memory from one AI to another.").version(version);
  const done = async (waits: Promise<boolean>) => ((await waits) ? NEEDS_USER : DONE);
  program.addCommand(act("port", "collect from one AI, save, and write to another", (job) => done(move(job, { from: "claude-code", to: "codex" })), [from().makeOptionMandatory(), to()], true, CODEX_READS));
  program.addCommand(act("push", "collect what's new and save what you accept", (job) => done(move(job, { from: "claude-code" })), [from().default("claude-code")]));
  program.addCommand(act("pull", "write what's saved to an AI", async (job) => {
    const contents = await job.store.read();
    if (isEmpty(contents)) {
      terminal.say("Your store is empty, so there's nothing to write. Run this first: hermitcrab push");
      return NEEDS_USER;
    }
    if (contents.clashes.length > 0 || contents.factClashes) {
      terminal.say("Two computers changed the same things in your store. Nothing was written. Choose between them first with: hermitcrab push");
      return NEEDS_USER;
    }
    return done(move(job, { to: "codex" }, contents));
  }, [to()], true, CODEX_READS));
  program.addCommand(act("check", "ask Codex what it loaded, and look for lines that don't fit it", async (job, { again }) => {
    const contents = await job.store.read();
    const checked = await checkArrived(job, contents);
    if (!checked) {
      terminal.say("Nothing was written to Codex yet, so there's nothing to check. Run this first: hermitcrab port --from claude-code --to codex");
      return NEEDS_USER;
    }
    terminal.say([checked.summary, ...[...checked.problems, ...checked.notes].filter((line) => line !== checked.summary).map((line) => `- ${line}`)].join("\n"));
    const waits = contents.clashes.length === 0 && !contents.factClashes && (await move(job, { to: "codex", onlyFit: true, again: again === true }, contents));
    return checked.ran && checked.problems.length === 0 && !waits ? DONE : NEEDS_USER;
  }, [new Option("--again", "bring back the lines you decided about earlier")], true, CODEX_READS));
  program.addCommand(act("status", "show what changed, and write nothing", async (job) => {
    await move(job, { from: "claude-code" });
    const contents = await job.store.read();
    if (!isEmpty(contents) && contents.clashes.length === 0 && !contents.factClashes) await move(job, { to: "codex" }, contents);
    return DONE;
  }, [], false));
  program.addCommand(act("import", "find facts about you in your chats, and save what you accept", (job, { paste }, [, file]) => done(importChats(job, { ...(paste && { paste }), ...(file && { file: resolve(file) }) })), [new Option("--paste", "paste a list of what the AI remembers about you")], true, "don't let Claude Code or Codex read your chats")
    .addArgument(new Argument("<ai>", "where the chats come from").choices(["chatgpt"])).argument("[file]", "the export, if it isn't in your Downloads folder"));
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

const names = (files: string[]) => files.map((path) => `~/${oneLine(path)}`).join(", ");

async function finishCutOff(job: Job): Promise<boolean> {
  if (!(await wasCutOff(job))) return false;
  const { restored, skipped } = await putBackCutOff(job);
  job.terminal.say(`An earlier run was cut off. Hermitcrab put back what it had written so far${restored.length > 0 ? `: ${names(restored)}` : ""}.`);
  if (skipped.length > 0) job.terminal.say(`These changed since, so they were left as they are now. They may still hold what that run wrote: ${names(skipped)}.`);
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
  terminal.say([`The last pull was on ${last.time.slice(0, 10)}.`, "Undoing it would:", ...last.files.map(({ path, isNew }) => `  ${isNew ? "delete  " : "put back"}  ~/${oneLine(path)}`)].join("\n"));
  if (dry) return NEEDS_USER;
  if (!job.yes && (await askOr(terminal, "Nothing was put back.", `Put back everything as it was before (${count(last.files.length, "file")})?`, [{ key: "y", label: "yes" }, { key: "n", label: "no" }])) !== "y") {
    terminal.say("Nothing was changed.");
    return DONE;
  }
  const { restored, skipped } = (await undoLast(job)) ?? { restored: [], skipped: [] };
  terminal.say(`Done: ${count(restored.length, "file")} as before. Your store stays as it is.`);
  if (skipped.length > 0) terminal.say(["These changed since then, so they were left alone:", ...skipped.map((path) => `  ~/${oneLine(path)}`)].join("\n"));
  return DONE;
}
