import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { answerIn, findMemoryExport, whatArrived, type Arrived } from "../connectors/claude-app/arrived.ts";
import { END, fitsLink, flat, isForClaude, linkFor, messagesFor, START, todoKey, todosFor, withTodaysIds, type Message, type Todo } from "../connectors/claude-app/message.ts";
import { say } from "../core/match.ts";
import { UserError, type Contents, type Fact } from "../core/types.ts";
import { readClaudeApp, writeClaudeApp, type ClaudeApp } from "../machine/claude-app.ts";
import { writeSafely } from "../machine/folder.ts";
import type { Job } from "./push.ts";
import type { Part } from "./report.ts";
import { askOr, writeOr } from "./terminal.ts";
import { count } from "./words.ts";

// Into Claude's app: the message is filled in, the user presses Send, and Claude's answer tells what arrived.

const NOTHING: Part = { lines: [], needs: [] };
const CHECK = "hermitcrab check --of claude-app";
const GO_ON = "To go on: hermitcrab pull --to claude-app";
const quoted = (text: string) => `"${text.length > 300 ? `${text.slice(0, 300)}…` : text}"`;

/** Hands Claude what's new. `before` is the store before the user said yes just now: what changed since needs no second yes. */
export async function toClaude(job: Job, { facts }: Contents, { file, before }: { file?: string; before?: Contents } = {}): Promise<Part> {
  const { terminal, dry, yes, machine } = job;
  const state = await readClaudeApp(machine);
  state.there = withTodaysIds(facts, state.there);
  const todos = todosFor(facts, state.there);
  const outside = facts.filter((fact) => fact.status === "active" && !isForClaude(fact)).length;
  if (outside > 0) terminal.say(`Claude: ${count(outside, "fact")} ${outside === 1 ? "holds" : "hold"} only in one project, so ${outside === 1 ? "it stays" : "they stay"} out.`);
  if (todos.length === 0) {
    terminal.say("Claude: nothing has changed since the last time, so nothing is sent.");
    return NOTHING;
  }
  const messages = messagesFor(todos);
  const isApp = await job.desktop.hasClaudeApp();
  const agreed = before !== undefined && todos.every((todo) => isNew(todo, facts, before.facts));
  if (!agreed || dry) terminal.say(showTodos(todos));
  if (messages.length > 1) terminal.say(`That makes ${messages.length} messages.`);
  if (dry) return { lines: [], needs: ["Send this to Claude"] };
  if (file) {
    const paths = await toFiles(messages, file);
    await handedOver(machine, state, todos);
    return { lines: [["Written", `the message for Claude, in ${paths.join(" and ")}`]], needs: [`Paste it into a new chat in Claude and send it. Then copy Claude's answer and run: ${CHECK}`] };
  }
  if (!agreed && !yes) {
    const key = await askOr(terminal, "Nothing was sent.", isApp ? "Open Claude with this message filled in? You only press Send." : "Get this message ready for Claude? You paste and send it.", [{ key: "y", label: "yes" }, { key: "n", label: "no" }]);
    if (key === "n") return NOTHING;
  }

  const others = othersIn(state, todos);
  const got: Arrived = { there: [], missing: [], different: [], lingering: [] };
  const unsent: Todo[] = [];
  const unchecked: Todo[] = [];
  for (const [n, message] of messages.entries()) {
    const how = await handOver(job, message, isApp);
    await handedOver(machine, state, message.todos);
    if (yes) return { lines: [["For Claude", `a message with ${changes(message.todos)}. ${how}`]], needs: [`Press Send in Claude. Then copy its answer and run: ${CHECK}`, ...(messages.length > 1 ? [`${count(messages.length - 1, "more message")} after that: hermitcrab pull --to claude-app`] : [])] };
    terminal.say(`\n${messages.length > 1 ? `Message ${n + 1} of ${messages.length}. ` : ""}${how}`);
    const { key, answer } = await waitForAnswer(job);
    if (key === "n") {
      unsent.push(...messages.slice(n).flatMap((m) => m.todos));
      forget(state, message.todos);
      await writeClaudeApp(machine, state);
      break;
    }
    if (key === "d") {
      unchecked.push(...message.todos);
      settle(state, { there: message.todos, missing: [], different: [], lingering: [] });
    } else {
      const arrived = whatArrived(message.todos, answer, others);
      got.there.push(...arrived.there);
      got.missing.push(...arrived.missing);
      got.different.push(...arrived.different);
      got.lingering.push(...arrived.lingering);
      settle(state, arrived);
    }
    await writeClaudeApp(machine, state);
  }
  return partOf(got, "by Claude's own answer", { unsent, unchecked });
}

/** What stands in Claude and should stay. */
const othersIn = ({ there }: ClaudeApp, todos: Todo[]): string[] => Object.entries(there).filter(([id]) => !todos.some((todo) => todo.gone.includes(id))).map(([, text]) => text);

/** Whether something to do comes from what the user just said yes to. */
function isNew({ add, gone }: Todo, now: Fact[], before: Fact[]): boolean {
  const as = (facts: Fact[], id: string) => {
    const fact = facts.find((f) => f.id === id);
    return fact && `${fact.status} ${flat(say(fact))}`;
  };
  return [...(add ? [add.id] : []), ...gone].every((id) => as(now, id) !== as(before, id));
}

async function handedOver(machine: string, state: ClaudeApp, todos: Todo[]): Promise<void> {
  state.asked = Date.now();
  state.open = [...new Set([...state.open, ...todos.map(todoKey)])];
  await writeClaudeApp(machine, state);
}
const forget = (state: ClaudeApp, todos: Todo[]): void => {
  const keys = new Set(todos.map(todoKey));
  state.open = state.open.filter((key) => !keys.has(key));
};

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
  let path = join(home, "Downloads", "for-claude.txt");
  for (let n = 2; await exists(path); n++) path = join(home, "Downloads", `for-claude-${n}.txt`);
  await toFiles([{ text, todos: [] }], path);
  return `The message is in ${path}, since there's no desktop here. Paste it into a new chat in Claude and send it. ${last}`;
}

const exists = (path: string) => stat(path).then(() => true, () => false);

async function toFiles(messages: Message[], file: string): Promise<string[]> {
  const paths = messages.map((_, n) => (n === 0 ? file : file.replace(/(\.[^./\\]*)?$/, `-${n + 1}$1`)));
  for (const path of paths) if (await exists(path)) throw new UserError("failed", `There's already something at ${path}, so nothing was written. Name another file.`);
  await mkdir(join(file, ".."), { recursive: true });
  for (const [n, message] of messages.entries()) await writeSafely(paths[n] as string, `${message.text}\n`);
  return paths;
}

/** Waits until the user copied Claude's answer. The clipboard is read only after they press Enter for it. */
async function waitForAnswer({ terminal, desktop }: Pick<Job, "terminal" | "desktop">): Promise<{ key: "c" | "d" | "n"; answer: string }> {
  const stopped = "What Claude confirmed so far is remembered.";
  for (;;) {
    const key = await askOr(terminal, stopped, "Did you copy Claude's answer?", [
      { key: "d", label: "it's sent and done, but don't check it" }, { key: "n", label: "I didn't send it" }, { key: "c", label: "yes, check what arrived" },
    ]);
    if (key !== "c") return { key: key === "d" ? "d" : "n", answer: "" };
    const text = (await desktop.paste()) ?? (await writeOr(terminal, stopped, `Paste Claude's answer here. It ends at the line ${END}.`, END));
    const answer = answerIn(text);
    if (answer !== null) return { key, answer };
    terminal.say(`That isn't Claude's answer: it has no line "${START}" with something below it. Copy the whole answer and try again.`);
  }
}

/**
 * Remembers what's in Claude now. What reads differently counts as there: Claude may choose its own words, and the report
 * names it. What should be gone and isn't stays on the list.
 */
function settle(state: ClaudeApp, { there: found, different, lingering }: Arrived): void {
  const stays = new Map(lingering.map(({ todo, old }) => [todo, old]));
  for (const todo of [...found, ...different.map((d) => d.todo)]) {
    for (const id of todo.gone) delete state.there[id];
    if (todo.add) state.there[todo.add.id] = todo.add.text;
    const old = stays.get(todo);
    // The new one arrived and the old one is still there: the next message asks to forget it.
    if (old !== undefined) state.there[todo.add?.id === todo.gone[0] ? `old:${todoKey(todo)}` : (todo.gone[0] ?? `old:${todoKey(todo)}`)] = old;
    forget(state, [todo]);
  }
}

function partOf({ there, missing, different, lingering }: Arrived, how: string, { unsent, unchecked }: { unsent: Todo[]; unchecked: Todo[] }): Part {
  const all = new Set([...there, ...missing, ...different.map((d) => d.todo), ...lingering.map((l) => l.todo)]);
  const [added, removed] = [[...all].filter((todo) => todo.add), [...all].filter((todo) => !todo.add)];
  const textOf = ({ add, old }: Todo) => quoted(add?.text ?? old ?? "");
  const isThere = (todo: Todo) => there.includes(todo);
  return {
    lines: [
      ...(added.length > 0 ? [["In Claude", `${added.filter(isThere).length} of ${added.length} stand in its memory as you accepted them, ${how}`] satisfies [string, string]] : []),
      ...(removed.length > 0 ? [["Taken out", `${removed.filter(isThere).length} of ${removed.length}, ${how}`] satisfies [string, string]] : []),
      ...(unchecked.length > 0 ? [["Not checked", `${changes(unchecked)}. You said it's done.`] satisfies [string, string]] : []),
    ],
    needs: [
      ...missing.map((todo) => `This isn't there: ${textOf(todo)}. Claude may not keep personal things that aren't about work. The next run sends it again.`),
      ...lingering.map(({ todo, old }) => `This is still there: ${quoted(old)}. ${todo.add && !isThere(todo) ? `It should read: ${textOf(todo)}. ` : ""}The next run asks again.`),
      ...different.map(({ todo, reads }) => `This reads differently: ${textOf(todo)}. Claude has: ${quoted(reads)}. If that's wrong, tell Claude.`),
      ...(unsent.length > 0 ? [`Not sent yet: ${changes(unsent)}. ${GO_ON}`] : []),
    ],
  };
}

/** What nobody sent can't be missing. It may be there all the same, when the user sent it later. Takes those out and returns them. */
function notSent(got: Arrived, unsent: Todo[]): Todo[] {
  const left = [...got.missing, ...got.lingering.map((l) => l.todo)].filter((todo) => unsent.includes(todo));
  got.missing = got.missing.filter((todo) => !left.includes(todo));
  got.lingering = got.lingering.filter(({ todo }) => !left.includes(todo));
  return left;
}

/** Checks what stands in Claude's memory: from an export of it in Downloads, or from Claude's answer on the clipboard. Null: nothing was ever handed over. */
export async function checkClaude(job: Job, { facts }: Contents): Promise<Part | null> {
  const { terminal, machine, home, dry } = job;
  const state = await readClaudeApp(machine);
  if (state.asked === 0) return null;
  state.there = withTodaysIds(facts, state.there);
  const todos = todosFor(facts, state.there);
  const [open, unsent] = [todos.filter((todo) => state.open.includes(todoKey(todo))), todos.filter((todo) => !state.open.includes(todoKey(todo)))];
  const file = await findMemoryExport(home, state.asked);
  if (file) {
    terminal.say(`Reading ${file.name}.`);
    // What was found earlier is looked for again.
    const settled = todosFor(facts.filter((fact) => state.there[fact.id] !== undefined && !todos.some((todo) => todo.add?.id === fact.id)), {});
    const got = whatArrived([...settled, ...todos], file.text, []);
    const left = notSent(got, unsent);
    if (!dry) {
      settle(state, got);
      for (const { add } of got.missing) if (add) delete state.there[add.id];
      forget(state, got.missing);
      await writeClaudeApp(machine, state);
    }
    return partOf(got, "by its export", { unsent: left, unchecked: [] });
  }
  if (todos.length === 0) {
    terminal.say("Claude: everything was confirmed the last time. To look again, export your memory in Claude's settings and run this again: it's found in your Downloads folder.");
    return partOf({ there: [], missing: [], different: [], lingering: [] }, "", { unsent, unchecked: [] });
  }
  if (dry) return { lines: [], needs: [`Not checked yet: ${changes(todos)}. ${CHECK}`] };
  const { key, answer } = await waitForAnswer(job);
  const none: Arrived = { there: [], missing: [], different: [], lingering: [] };
  if (key === "n") return partOf(none, "", { unsent: todos, unchecked: [] });
  const got = key === "d" ? { ...none, there: open } : whatArrived(todos, answer, othersIn(state, todos));
  const left = key === "d" ? unsent : notSent(got, unsent);
  settle(state, got);
  await writeClaudeApp(machine, state);
  return key === "d" ? partOf(none, "", { unsent: left, unchecked: open }) : partOf(got, "by Claude's own answer", { unsent: left, unchecked: [] });
}
