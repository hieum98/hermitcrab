import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { answerIn, findMemoryExport, whatArrived, type Arrived } from "../connectors/claude-app/arrived.ts";
import { END, fitsLink, isForClaude, linkFor, messagesFor, START, todosFor, type Message, type There, type Todo } from "../connectors/claude-app/message.ts";
import type { Contents } from "../core/types.ts";
import { readClaudeApp, writeClaudeApp } from "../machine/claude-app.ts";
import { writeSafely } from "../machine/folder.ts";
import type { Job } from "./push.ts";
import type { Part } from "./report.ts";
import { askOr } from "./terminal.ts";
import { count } from "./words.ts";

// Into Claude's app: the message is filled in, the user presses Send, and Claude's answer tells what arrived.

const NOTHING: Part = { lines: [], needs: [] };
const CHECK = "hermitcrab check --of claude-app";
const quoted = (text: string) => `"${text.length > 300 ? `${text.slice(0, 300)}…` : text}"`;

/** Hands Claude what's new. `agreed`: the user just said yes to the same facts. Returns what to report. */
export async function toClaude(job: Job, { facts }: Contents, { file, agreed = false }: { file?: string; agreed?: boolean } = {}): Promise<Part> {
  const { terminal, dry, yes, machine } = job;
  const state = await readClaudeApp(machine);
  const todos = todosFor(facts, state.there);
  const outside = facts.filter((fact) => fact.status === "active" && !isForClaude(fact)).length;
  if (outside > 0) terminal.say(`Claude: ${count(outside, "fact")} ${outside === 1 ? "holds" : "hold"} only in one project, so ${outside === 1 ? "it stays" : "they stay"} out.`);
  if (todos.length === 0) {
    terminal.say("Claude: nothing has changed since the last time, so nothing is sent.");
    return NOTHING;
  }
  const messages = messagesFor(todos);
  const isApp = await job.desktop.hasClaudeApp();
  if (!agreed || dry) terminal.say(showTodos(todos));
  if (messages.length > 1) terminal.say(`That makes ${messages.length} messages.`);
  if (dry) return { lines: [], needs: ["Send this to Claude"] };
  if (file) {
    const paths = await toFiles(messages, file);
    return { lines: [["Written", `the message for Claude, in ${paths.join(" and ")}`]], needs: [`Paste it into a new chat in Claude and send it. Then copy Claude's answer and run: ${CHECK}`] };
  }
  if (!agreed && !yes) {
    const key = await askOr(terminal, "Nothing was sent.", isApp ? "Open Claude with this message filled in? You only press Send." : "Get this message ready for Claude? You paste and send it.", [{ key: "y", label: "yes" }, { key: "n", label: "no" }]);
    if (key === "n") return NOTHING;
  }

  const got: Arrived = { there: [], missing: [], different: [] };
  const unsent: Todo[] = [];
  const unchecked: Todo[] = [];
  for (const [n, message] of messages.entries()) {
    const how = await handOver(job, message, isApp);
    state.asked = Date.now();
    await writeClaudeApp(machine, state);
    if (yes) return { lines: [["For Claude", `a message with ${changes(message.todos)}. ${how}`]], needs: [`Press Send in Claude. Then copy its answer and run: ${CHECK}`, ...(messages.length > 1 ? [`${count(messages.length - 1, "more message")} after that: hermitcrab pull --to claude-app`] : [])] };
    terminal.say(`\n${messages.length > 1 ? `Message ${n + 1} of ${messages.length}. ` : ""}${how}`);
    const { key, answer } = await waitForAnswer(job);
    if (key === "n") {
      unsent.push(...messages.slice(n).flatMap((m) => m.todos));
      break;
    }
    if (key === "d") unchecked.push(...message.todos);
    const arrived = key === "c" ? whatArrived(message.todos, answer) : { there: message.todos, missing: [], different: [] };
    if (key === "c") for (const part of ["there", "missing"] as const) got[part].push(...arrived[part]);
    got.different.push(...arrived.different);
    settle(state.there, arrived);
    await writeClaudeApp(machine, state);
  }
  return partOf(got, { unsent, unchecked });
}

const changes = (todos: Todo[]): string => {
  const n = { add: 0, change: 0, remove: 0 };
  for (const todo of todos) n[!todo.add ? "remove" : todo.old === undefined ? "add" : "change"]++;
  return [n.add > 0 && `${count(n.add, "fact")} to add`, n.change > 0 && `${n.change} to change`, n.remove > 0 && `${n.remove} to take out`].filter(Boolean).join(", ");
};

const showTodos = (todos: Todo[]): string => [`\nClaude: ${changes(todos)}.`, ...todos.flatMap(({ add, old }) => (add ? [`  ${old === undefined ? "new   " : "change"}  ${quoted(add.text)}`, ...(old === undefined ? [] : [`          was: ${quoted(old)}`])] : [`  remove  ${quoted(old ?? "")}`]))].join("\n");

/** Opens Claude with the message, or puts it on the clipboard, or into a file. Whatever works here first. Says what the user does next. */
async function handOver({ desktop, home }: Job, { text }: Message, isApp: boolean): Promise<string> {
  const last = "When it has answered, copy its whole answer.";
  if (isApp && fitsLink(text) && (await desktop.open(linkFor(text)))) return `Claude is open with the message filled in. Press Send there. ${last}`;
  if (await desktop.copy(text)) {
    await desktop.open("https://claude.ai/new");
    return `The message is on your clipboard. Paste it into a new chat in Claude and send it. ${last}`;
  }
  const [path] = await toFiles([{ text, todos: [] }], join(home, "Downloads", "for-claude.txt"));
  return `The message is in ${path}, since there's no desktop here. Paste it into a new chat in Claude and send it. ${last}`;
}

async function toFiles(messages: Message[], file: string): Promise<string[]> {
  const paths = messages.map((_, n) => (n === 0 ? file : file.replace(/(\.[^./\\]*)?$/, `-${n + 1}$1`)));
  await mkdir(join(file, ".."), { recursive: true });
  for (const [n, message] of messages.entries()) await writeSafely(paths[n] as string, `${message.text}\n`);
  return paths;
}

/** Waits until the user copied Claude's answer. The clipboard is read only after they press Enter for it. */
async function waitForAnswer({ terminal, desktop }: Pick<Job, "terminal" | "desktop">): Promise<{ key: "c" | "d" | "n"; answer: string }> {
  for (;;) {
    const key = await askOr(terminal, "What Claude confirmed so far is remembered.", "Did you copy Claude's answer?", [
      { key: "d", label: "it's sent and done, but don't check it" }, { key: "n", label: "I didn't send it" }, { key: "c", label: "yes, check what arrived" },
    ]);
    if (key !== "c") return { key: key === "d" ? "d" : "n", answer: "" };
    const text = (await desktop.paste()) ?? (await terminal.write(`Paste Claude's answer here. It ends at the line ${END}.`, END));
    const answer = answerIn(text);
    if (answer !== null) return { key, answer };
    terminal.say(`That isn't Claude's answer: it has no line "${START}" with something below it. Copy the whole answer and try again.`);
  }
}

/** Remembers what's in Claude now. What reads differently counts as there: Claude may choose its own words, and the report names it. */
function settle(there: There, { there: found, different }: Arrived): void {
  for (const { gone, add } of [...found, ...different.map((d) => d.todo)]) {
    for (const id of gone) delete there[id];
    if (add) there[add.id] = add.text;
  }
}

function partOf({ there, missing, different }: Arrived, { unsent, unchecked }: { unsent: Todo[]; unchecked: Todo[] }): Part {
  const asked = there.length + missing.length + different.length;
  const textOf = ({ add, old }: Todo) => quoted(add?.text ?? old ?? "");
  return {
    lines: [
      ...(asked > 0 ? [["In Claude", `${there.length} of ${asked} stand in its memory as you accepted them, by Claude's own answer`] satisfies [string, string]] : []),
      ...(unchecked.length > 0 ? [["Not checked", `${changes(unchecked)}. You said it's done.`] satisfies [string, string]] : []),
    ],
    needs: [
      ...missing.map((todo) => (todo.add ? `This isn't there: ${textOf(todo)}. Claude may not keep personal things that aren't about work. The next run sends it again.` : `This is still there: ${textOf(todo)}. The next run asks again.`)),
      ...different.map(({ todo, reads }) => `This reads differently: ${textOf(todo)}. Claude has: ${quoted(reads)}. If that's wrong, tell Claude.`),
      ...(unsent.length > 0 ? [`Not sent yet: ${changes(unsent)}. To go on: hermitcrab pull --to claude-app`] : []),
    ],
  };
}

/** Checks what stands in Claude's memory: from an export of it in Downloads, or from Claude's answer on the clipboard. Null: there's nothing to check. */
export async function checkClaude(job: Job, { facts }: Contents): Promise<Part | null> {
  const { terminal, machine, home, dry } = job;
  const state = await readClaudeApp(machine);
  const open = todosFor(facts, state.there);
  const all = [...todosFor(facts, {}), ...open.filter((todo) => !todo.add)];
  if (state.asked === 0 || all.length === 0) return null;
  const file = await findMemoryExport(home, state.asked);
  const arrived = async (): Promise<Arrived | null> => {
    if (file) {
      terminal.say(`Reading ${file.name}.`);
      return whatArrived(all, file.text);
    }
    if (open.length === 0) {
      terminal.say("Claude: everything was found there the last time. To look again, export your memory in Claude's settings and run this again: it's found in your Downloads folder.");
      return { there: [], missing: [], different: [] };
    }
    if (dry) return null;
    const { key, answer } = await waitForAnswer(job);
    return key === "n" ? null : key === "d" ? { there: open, missing: [], different: [] } : whatArrived(open, answer);
  };
  const got = await arrived();
  if (!got) return { lines: [], needs: [`Not sent or checked yet: ${changes(open)}. To go on: hermitcrab pull --to claude-app`] };
  if (!dry) {
    settle(state.there, got);
    if (file) for (const { add } of got.missing) if (add) delete state.there[add.id];
    await writeClaudeApp(machine, state);
  }
  return partOf(got, { unsent: [], unchecked: [] });
}
