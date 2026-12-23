import { randomUUID } from "node:crypto";
import { factsByAI, ownWords, partsOf } from "../connectors/chatgpt/facts.ts";
import { findExport, readExport, type FoundExport } from "../connectors/chatgpt/find.ts";
import { factsByRules, factsFromList, factsWrittenDown, type ChatFact } from "../connectors/chatgpt/rules.ts";
import { ExportError, type Chat } from "../connectors/chatgpt/types.ts";
import { findReader, type Reader } from "../connectors/reader.ts";
import { closeness, shapeOf, tidy, type Shape } from "../core/match.ts";
import { UserError, type Contents, type Fact, type Source } from "../core/types.ts";
import { noteWithKey } from "../guard/scanner.ts";
import { keepWaiting, printOfChat, readChats, readWaiting, settleChats, type Read, type Waiting } from "../machine/chats.ts";
import type { Job } from "./push.ts";
import { answerOf, type Answer, type Answers, type Decision } from "./review.ts";
import type { Choice } from "./run.ts";
import { askOr } from "./terminal.ts";
import { count, factLine, oneLine } from "./words.ts";

// From a ChatGPT export to facts the user accepts.

/** How many chats an AI reads at first when there are more, and what --yes takes. */
const FIRST = 200;
/** One fact said in many chats keeps this many of them as its sources. */
const MOST_SOURCES = 5;

export interface FromChats {
  /** Whether there's anything to decide. */
  open: boolean;
  /** What's still to do after this run, for the report. */
  waiting: string[];
  /** Made afresh each time, so that an answer can be changed. */
  draft(answers: Answers): { decisions: Decision[]; contents: Contents; saved: number; leftOut: number };
  /** Saves a draft and remembers the chats as read. Returns whether the store changed. */
  save(contents: Contents): Promise<boolean>;
}

export interface Given {
  file?: string;
  /** Start from a list of saved memories that the user pastes. */
  paste?: boolean;
}

const WHOLE = "Nothing was saved.";
export const HOW_TO_EXPORT = "In ChatGPT, open Settings > Data controls > Export data. OpenAI mails you a link, sometimes only after days. Download the ZIP and run this again: it's found in your Downloads folder.";

/** Finds what the chats say about the user, and compares it with the store. Null: there's no export. */
export async function gatherChats(job: Job, given: Given, now: Contents, askForList: () => Promise<string | null>): Promise<FromChats | null> {
  const { terminal, machine, dry } = job;
  const settled = await readChats(machine);
  const kept = await readWaiting(machine);
  const read: Read = {};
  const waiting: string[] = [];
  let facts: ChatFact[] = [];

  const found = given.paste ? null : await theExport(job, given.file);
  if (!found) {
    const list = await askForList();
    if (list === null) return null;
    facts = factsFromList(list);
    terminal.say(`${count(facts.length, "saved memory", "saved memories")} in that text.`);
  } else {
    const { chats, skipped } = found.export;
    const words = new Map(chats.map((chat) => [chat.id, printOfChat(chat.messages.filter((m) => m.role === "user").map((m) => m.text))]));
    const isDone = (chat: Chat, by: Read) => by[chat.id]?.print === words.get(chat.id);
    terminal.say(`${found.name}: ${about(chats)}`);
    if (skipped > 0) terminal.say(`${count(skipped, "chat")} couldn't be read.`);
    const fresh = chats.filter((chat) => !isDone(chat, settled));
    if (Object.keys(settled).length > 0 && fresh.length > 0) terminal.say(`${fresh.length} of them ${fresh.length === 1 ? "is" : "are"} new or changed.`);
    const isFresh = new Set(fresh.map((chat) => chat.id));
    // Found in an earlier run and not decided yet. A chat that went on since is read again.
    const still = new Set(chats.filter((chat) => isDone(chat, kept.read)).map((chat) => chat.id));
    facts = kept.facts.filter((fact) => still.has(fact.chat));
    for (const id of still) read[id] = kept.read[id] as Read[string];
    const reader = job.ai ? await findReader(job.home, job.env) : null;
    if (job.ai && !reader) terminal.say("Neither Claude Code nor Codex is here and signed in, so only plain sentences like \"I prefer...\" are found.");
    const unread = chats.filter((chat) => !still.has(chat.id) && (isFresh.has(chat.id) || (reader && !settled[chat.id]?.offered)));

    let byRules = unread;
    if (reader && unread.length > 0) {
      const { chosen, isNo } = await consent(job, unread, reader);
      if (chosen.length > 0) {
        byRules = [];
        const parts = await partsOf(chosen);
        const inParts = new Set(parts.flatMap((part) => part.chats.map((chat) => chat.id)));
        // Nothing to read in these.
        for (const chat of chosen) if (!inParts.has(chat.id)) read[chat.id] = { print: words.get(chat.id) ?? "", offered: true };
        const isWhole = await factsByAI(parts, reader, async (more, done) => {
          facts.push(...more);
          for (const chat of done) read[chat.id] = { print: words.get(chat.id) ?? "", offered: true };
          await keepWaiting(machine, { read, facts } satisfies Waiting);
          terminal.say(`Read ${Object.keys(read).filter((id) => inParts.has(id)).length} of ${count(inParts.size, "chat")}.`);
        });
        if (!isWhole) waiting.push(`${reader.name} stopped before it had read everything. What it had read is kept. Run this again later to go on.`);
        const older = unread.length - chosen.length;
        if (older > 0) waiting.push(`${count(older, "older chat")} ${older === 1 ? "is" : "are"} left. Run this again to go on with ${older === 1 ? "it" : "them"}.`);
      }
      for (const chat of byRules) read[chat.id] = { print: words.get(chat.id) ?? "", offered: isNo };
    } else for (const chat of byRules) read[chat.id] = { print: words.get(chat.id) ?? "", offered: false };
    facts.push(...factsByRules(byRules), ...factsWrittenDown({ ...found.export, savedMemories: found.export.savedMemories.filter((m) => m.chatId === null || read[m.chatId] !== undefined) }));
  }

  const clean: ChatFact[] = [];
  for (const fact of facts) if (!(await noteWithKey(`${fact.text}\n${fact.quote}`))) clean.push(fact);
  const lines = sorted(clean, now.facts);
  const make: FromChats["draft"] = (answers) => draftOf(lines, now, answers, job.today);
  return {
    open: lines.fresh.length > 0,
    waiting,
    draft: make,
    async save(contents) {
      const writes = contents.facts !== now.facts;
      if (writes) {
        const { factClashes: _, ...rest } = contents;
        await job.store.write(rest, now.version);
      }
      if (!dry && found) await settleChats(machine, { ...settled, ...read });
      return writes;
    },
  };
}

export async function theExport(job: Job, file: string | undefined): Promise<FoundExport | null> {
  try {
    return file ? await readExport(file) : await findExport(job.home);
  } catch (error) {
    throw error instanceof ExportError ? new UserError("failed", `${error.message} ${WHOLE}`) : error;
  }
}

function about(chats: Chat[]): string {
  const days = chats.flatMap((chat) => [chat.createdAt, chat.updatedAt]).filter((d) => d !== null).map((d) => d.slice(0, 10)).sort();
  const [first, last] = [days[0], days.at(-1)];
  return `${count(chats.length, "chat")}, ${count(chats.reduce((n, chat) => n + chat.messages.length, 0), "message")}${first ? (first === last ? `, from ${first}` : `, from ${first} to ${last}`) : ""}.`;
}

/** Asks before an AI reads anything. Newest chats first. */
async function consent({ terminal, dry, yes }: Job, unread: Chat[], { name, costs }: Reader): Promise<{ chosen: Chat[]; isNo: boolean }> {
  const newest = [...unread].sort((a, b) => (b.updatedAt ?? b.createdAt ?? "").localeCompare(a.updatedAt ?? a.createdAt ?? ""));
  const some = newest.slice(0, FIRST);
  const size = (chats: Chat[]) => chats.reduce((n, chat) => n + ownWords(chat).length, 0).toLocaleString("en-US");
  const what = `What you wrote in ${count(unread.length, "chat")} (${size(unread)} characters) can go to ${name}, ${costs ? "on your API key, which costs money" : "on your own plan and within its limits"}. Keys are taken out first, it gets no tools, and of a very long message it reads only the start and the end.`;
  if (dry) {
    terminal.say(`${what}\nThis look leaves that out, so below stand only plain sentences like "I prefer...".`);
    return { chosen: [], isNo: false };
  }
  if (yes && costs) {
    terminal.say(`${name} runs on an API key here, and reading costs money. So only plain sentences like "I prefer..." are found. To let it read, run this without --yes.`);
    return { chosen: [], isNo: false };
  }
  if (yes) {
    terminal.say(`${name} reads what you wrote in ${some.length < unread.length ? `the newest ${some.length} of ${unread.length} chats` : count(some.length, "chat")} (${size(some)} characters), on your own plan.`);
    return { chosen: some, isNo: false };
  }
  const choices: Choice[] = some.length < newest.length
    ? [{ key: "y", label: `yes, the newest ${FIRST} for now (${size(some)} characters)` }, { key: "a", label: "yes, all of them" }]
    : [{ key: "y", label: "yes" }];
  const key = await askOr(terminal, WHOLE, `${what} Shall it look for lasting facts about you?`, [...choices, { key: "n", label: 'no, only look for plain sentences like "I prefer..."' }]);
  return { chosen: key === "n" ? [] : key === "a" ? newest : some, isNo: key === "n" };
}

interface Line {
  fact: ChatFact;
  sources: Source[];
  /** The one it's close to: saved already, or said in a newer chat. */
  near?: { text: string; saved?: Fact; newer?: Line; isOlder: boolean };
}
interface Lines {
  fresh: Line[];
  /** Saved already, and now also said here. */
  known: Map<string, Source[]>;
}

const toSource = (fact: ChatFact): Source => ({ ai: "chatgpt", ref: `${fact.chat || "saved"}#${fact.title.replace(/\s+/g, " ").slice(0, 80)}`, date: fact.date, quote: fact.quote });

/** One line for each thing said, newest first. What's saved or was rejected before doesn't come up again. */
function sorted(found: ChatFact[], saved: Fact[]): Lines {
  const shapes = saved.filter((fact) => fact.scope === "all").map((fact) => ({ fact, key: tidy(fact.text), shape: shapeOf(fact.under ? `${fact.under}: ${fact.text}` : fact.text) }));
  const out: { line: Line; key: string; shape: Shape }[] = [];
  const known: Lines["known"] = new Map();
  const add = (sources: Source[], source: Source) => {
    if (sources.length < MOST_SOURCES && !sources.some((s) => s.ref === source.ref)) sources.push(source);
  };
  for (const fact of [...found].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))) {
    const [key, shape] = [tidy(fact.text), shapeOf(fact.text)];
    const isSame = (other: { key: string; shape: Shape }) => other.key === key || closeness(other.shape, shape) === 1;
    if (shapes.some((s) => s.fact.status === "rejected" && isSame(s))) continue;
    const old = shapes.find((s) => s.fact.status === "active" && isSame(s));
    if (old) {
      const sources = known.get(old.fact.id) ?? [];
      add(sources, toSource(fact));
      known.set(old.fact.id, sources);
      continue;
    }
    const twin = out.find(isSame);
    if (twin) {
      add(twin.line.sources, toSource(fact));
      twin.line.fact.isPrivate ||= fact.isPrivate;
      continue;
    }
    const line: Line = { fact: { ...fact }, sources: [toSource(fact)] };
    const near = [
      ...shapes.filter((s) => s.fact.status === "active").map((s) => ({ share: closeness(s.shape, shape), near: { text: s.fact.text, saved: s.fact, isOlder: s.fact.sources.every((source) => source.date < fact.date) } })),
      ...out.filter((o) => !o.line.near).map((o) => ({ share: closeness(o.shape, shape), near: { text: o.line.fact.text, newer: o.line, isOlder: false } })),
    ].sort((a, b) => b.share - a.share)[0];
    if (near && near.share > 0) line.near = near.near;
    out.push({ line, key, shape });
  }
  return { fresh: out.map(({ line }) => line), known };
}

const FRESH = "From your ChatGPT chats";
const CLOSE = "Close to something you already have";
const PRIVATE = "Private: health, money, belief or other people. Left out unless you pick them";
const OWN: Choice = { key: "t", label: "yes, in my own words" };
const NEVER: Choice = { key: "r", label: "no, and never ask again" };
const LEAVE: Choice = { key: "s", label: "leave it out" };

function decisionOf({ fact, sources, near }: Line, n: number): Decision {
  const group = fact.isPrivate ? PRIVATE : near ? CLOSE : FRESH;
  const lines = [
    ...(tidy(fact.quote) === tidy(fact.text) ? [] : [`you wrote: "${cut(fact.quote)}"`]),
    ...(near ? [`${near.saved ? "saved already" : "said later"}: ${factLine({ text: near.text, scope: "all" })}`] : []),
    [fact.title && oneLine(cut(fact.title, 80)), fact.date, ...(sources.length > 1 ? [`and in ${count(sources.length - 1, "other chat")}`] : [])].filter(Boolean).join(", "),
  ];
  const pair: Choice[] = [{ key: "y", label: "take this one instead" }, { key: "b", label: "keep both" }, OWN, { key: "o", label: "keep the other one" }];
  return {
    id: `chat ${n}`, group, name: factLine({ text: fact.text, scope: "all" }), lines, question: near ? "These two are close. What should stay?" : "Save this?",
    choices: near ? pair : [{ key: "y", label: "yes" }, OWN, NEVER, LEAVE],
    suggested: near ? (near.isOlder && !fact.isPrivate ? "y" : "o") : fact.isPrivate ? "s" : "y",
    all: { question: `${group}: take all as suggested?`, choices: [{ key: "a", label: "yes, as suggested" }, { key: "c", label: "choose one by one" }] },
  };
}
const cut = (text: string, most = 200) => (text.length > most ? `${text.slice(0, most)}…` : text);

function draftOf({ fresh, known }: Lines, now: Contents, answers: Answers, today: string): ReturnType<FromChats["draft"]> {
  const order = [FRESH, CLOSE, PRIVATE];
  const items = fresh.map((line, n) => ({ line, decision: decisionOf(line, n) })).sort((a, b) => order.indexOf(a.decision.group) - order.indexOf(b.decision.group));
  const facts = new Map(now.facts.map((fact) => [fact.id, fact]));
  for (const [id, sources] of known) {
    const fact = facts.get(id) as Fact;
    const more = sources.filter((source) => !fact.sources.some((s) => s.ref === source.ref)).slice(0, Math.max(0, MOST_SOURCES - fact.sources.filter((s) => s.ai === "chatgpt").length));
    if (more.length > 0) facts.set(id, { ...fact, sources: [...fact.sources, ...more] });
  }
  const [counts, ids, isOut] = [{ saved: 0, leftOut: 0 }, new Map<Line, string>(), new Set<Line>()];
  const put = (line: Line, { key, words }: Answer, replaces: string[]) => {
    const { fact, sources } = line;
    const isTaken = key !== "r" && key !== "o";
    const id = randomUUID();
    if (isTaken) ids.set(line, id);
    facts.set(id, { id, text: words ?? fact.text, kind: fact.kind, scope: "all", home: "personal", status: isTaken ? "active" : "rejected", sources, approved: isTaken ? today : null, updated: today, replaces });
    if (isTaken) counts.saved++;
  };
  for (const { line, decision } of items) {
    const answer = answerOf(answers, decision);
    if (answer.key === "s") counts.leftOut++;
    else if (line.near && ["y", "t"].includes(answer.key)) {
      const { saved, newer } = line.near;
      if (saved) facts.set(saved.id, { ...saved, status: "retired", updated: today });
      if (newer) isOut.add(newer);
      put(line, answer, saved ? [saved.id] : []);
    } else put(line, answer, []);
  }
  // Another line of this list took the place of these.
  for (const line of isOut) {
    const id = ids.get(line);
    if (!id) continue;
    facts.set(id, { ...(facts.get(id) as Fact), status: "rejected", approved: null });
    counts.saved--;
  }
  const before = new Map(now.facts.map((fact) => [fact.id, fact]));
  const isChanged = [...facts].some(([id, fact]) => before.get(id) !== fact);
  return { decisions: items.map(({ decision }) => decision), contents: isChanged ? { ...now, facts: [...facts.values()] } : now, ...counts };
}
