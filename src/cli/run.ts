import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Command, CommanderError, Option } from "commander";
import { lastRun, putBackCutOff, undoLast, wasCutOff } from "../apply/apply.ts";
import { UserError, type Contents } from "../core/types.ts";
import { machineFolder, withLock } from "../machine/folder.ts";
import { localStore } from "../stores/local.ts";
import { pull } from "./pull.ts";
import { KeyFound, push, type Job } from "./push.ts";
import { askOr, safe, Stopped } from "./terminal.ts";
import { count, oneLine } from "./words.ts";

/** One possible answer to a question. */
export interface Choice {
  key: string;
  label: string;
}

/** Where Hermitcrab talks to the user. */
export interface Terminal {
  /** False when nobody is there to answer, for example in a script. */
  interactive: boolean;
  say(text: string): void;
  /** Returns the key of the choice the user made. The last choice is the safe one, for when they only press Enter. */
  ask(question: string, choices: Choice[]): Promise<string>;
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
  };
  let code = DONE;
  const act = (name: string, does: string, fn: (job: Job) => Promise<number>, options: Option[] = [], canWrite = true) => {
    const command = new Command(name).description(does);
    for (const option of options) command.addOption(option);
    if (canWrite) command.option("--dry-run", "only show what would happen");
    command.action(async (given: { dryRun?: boolean }) => {
      const machine = machineFolder(world.env, world.platform, world.home);
      const dry = !canWrite || given.dryRun === true || !terminal.interactive;
      const job: Job = { home: world.home, machine, store: localStore(join(machine, "store")), terminal, today: world.now.toISOString().slice(0, 10), dry };
      checkFolders(world);
      code = dry ? await look(job, fn) : await withLock(machine, async () => {
        const finished = await finishCutOff(job);
        // The user wanted that run undone, and now it is. Going on would undo the one before it too.
        return finished && name === "undo" ? DONE : fn(job);
      });
    });
    return command;
  };
  const from = () => new Option("--from <ai>", "the AI to collect from").choices(["claude-code"]);
  const to = () => new Option("--to <ai>", "the AI to write to").choices(["codex"]).makeOptionMandatory();

  const program = new Command("hermitcrab").description("Move your AI setup and memory from one AI to another.").version(version);
  program.addCommand(act("port", "collect from one AI, save, and write to another", async (job) => {
    const pushed = await push(job);
    if (isEmpty(pushed.contents)) {
      terminal.say("Your store is empty, so nothing is written to Codex.");
      return job.dry && pushed.open ? NEEDS_USER : DONE;
    }
    return (await pull(job, pushed.contents, world.env)) || (job.dry && pushed.open) ? NEEDS_USER : DONE;
  }, [from().makeOptionMandatory(), to()]));
  program.addCommand(act("push", "collect what's new and save what you accept", async (job) => ((await push(job)).open && job.dry ? NEEDS_USER : DONE), [from().default("claude-code")]));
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
    return (await pull(job, contents, world.env, "- What was left out while collecting: see hermitcrab status")) ? NEEDS_USER : DONE;
  }, [to()]));
  program.addCommand(act("status", "show what changed, and write nothing", async (job) => {
    await push(job);
    const contents = await job.store.read();
    if (!isEmpty(contents) && contents.clashes.length === 0 && !contents.factClashes) await pull(job, contents, world.env);
    return DONE;
  }, [], false));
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

/** Nothing was ever saved. A store that was emptied since still has things to take out of an AI. */
const isEmpty = ({ setup, facts, version }: Contents) => setup.size === 0 && facts.length === 0 && version.general.length === 0 && version.personal.length === 0;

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
  if ((await askOr(terminal, "Nothing was put back.", `Put back everything as it was before (${count(last.files.length, "file")})?`, [{ key: "y", label: "yes" }, { key: "n", label: "no" }])) !== "y") {
    terminal.say("Nothing was changed.");
    return DONE;
  }
  const { restored, skipped } = (await undoLast(job)) ?? { restored: [], skipped: [] };
  terminal.say(`Done: ${count(restored.length, "file")} as before. Your store stays as it is.`);
  if (skipped.length > 0) terminal.say(["These changed since then, so they were left alone:", ...skipped.map((path) => `  ~/${oneLine(path)}`)].join("\n"));
  return DONE;
}
