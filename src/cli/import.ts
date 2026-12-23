import type { Contents } from "../core/types.ts";
import { gatherChats, HOW_TO_EXPORT, type Drafted, type Given } from "./chats.ts";
import { refuse } from "./move.ts";
import type { Job } from "./push.ts";
import type { Part } from "./report.ts";
import { review, showList, type Answers, type Draft } from "./review.ts";
import { askOr, writeOr } from "./terminal.ts";
import { count } from "./words.ts";

type Found = Draft & Drafted;
/** Null contents: the user has to do something first, or said no. */
export interface Imported extends Part {
  contents: Contents | null;
  /** The store before this run, if the user said yes to a list just now. */
  before: Contents | null;
}

const REQUEST = "List everything you remember about me, one thing on each line and word for word as you saved it. Write nothing else.";
const EXPORT_PAGE = "https://chatgpt.com/#settings/DataControls";

/** From a ChatGPT export to accepted facts in the store: one list and one yes. */
export async function importChats(job: Job, given: Given): Promise<Imported> {
  const { terminal, dry, store, yes } = job;
  const stop = (needs: string[] = []): Imported => ({ contents: null, before: null, lines: [], needs });
  const now = await store.read();
  if (now.clashes.length > 0 || now.factClashes) return stop(["Two computers changed the same things in your store. Nothing was read. Choose between them first with: hermitcrab push"]);
  const chats = await gatherChats(job, given, now, () => savedMemories(job, given.paste === true));
  if (!chats) return stop([HOW_TO_EXPORT]);

  const make = async (answers: Answers): Promise<Found> => ({ ...chats.draft(answers), show: () => {}, print: "", question: "Save this? To change a line, type its number.", canSaveOnly: false });
  let last = await make(new Map());
  if (!chats.open) terminal.say("There's nothing new in it.");
  if (dry) {
    showList(last.decisions, new Map(), terminal);
    return { contents: last.contents, before: null, lines: [], needs: [...chats.waiting, ...(chats.open ? [`Decide about ${count(last.decisions.length, "thing")} from your chats`] : [])] };
  }
  if (chats.open) {
    const { draft, key } = await review(make, terminal, refuse, yes, new Map(), last);
    if (key === "n") {
      terminal.say(chats.isKept ? "Nothing was saved. What was found is kept on this computer until you decide: run this again." : "Nothing was saved.");
      return stop();
    }
    last = draft;
  }
  const wrote = await chats.save(last);
  return {
    contents: wrote ? await store.read() : now,
    before: chats.open ? now : null, needs: chats.waiting,
    lines: [
      ...(chats.open || chats.waiting.length > 0 ? [["Saved", last.saved > 0 ? `${count(last.saved, "fact")}, each with your own words behind it` : "nothing"] satisfies [string, string]] : []),
      ...last.replaced.map(({ old, now: text }): [string, string] => ["Replaced", `"${old}" with "${text}", which you said later`]),
      ...(last.leftOut > 0 ? [["Left out", `${count(last.leftOut, "thing")}. To see ${last.leftOut === 1 ? "it" : "them"} again: hermitcrab import chatgpt --again`] satisfies [string, string]] : []),
      ...(last.later.length > 0 ? [["Next time", count(last.later.length, "thing")] satisfies [string, string]] : []),
    ],
  };
}

/** Without an export: what ChatGPT remembers about the user, as it writes it out. Null: the user waits for the export. */
async function savedMemories({ terminal, desktop, dry, yes }: Job, isAsked: boolean): Promise<string | null> {
  if (!isAsked) terminal.say(`There's no ChatGPT export in your Downloads folder.\n${HOW_TO_EXPORT}`);
  if (dry || yes || !terminal.interactive) return null;
  if (!isAsked) {
    const key = await askOr(terminal, "Nothing was saved.", "What now?", [
      { key: "e", label: "open ChatGPT's settings, to ask for the export" },
      { key: "m", label: "start with what ChatGPT remembers about me, without the export" },
      { key: "n", label: "nothing for now" },
    ]);
    if (key === "e" && !(await desktop.open(EXPORT_PAGE))) terminal.say(`That page is ${EXPORT_PAGE}`);
    if (key !== "m") return null;
  }
  if (isAsked || !(await desktop.copy(REQUEST))) return writeOr(terminal, "Nothing was saved.", `Paste what ChatGPT remembers about you, one thing on each line. An empty line ends it.\nTo get it, ask ChatGPT: "${REQUEST}"`);
  await desktop.open("https://chatgpt.com/");
  terminal.say("The request is on your clipboard. Paste it into a new chat in ChatGPT and send it. Then copy ChatGPT's answer.");
  for (;;) {
    const key = await askOr(terminal, "Nothing was saved.", "Did you copy ChatGPT's answer?", [{ key: "n", label: "no, stop" }, { key: "c", label: "yes, read it" }]);
    if (key === "n") return null;
    const text = await desktop.paste();
    if (text && !text.trim().startsWith(REQUEST.slice(0, 40))) return text;
    terminal.say("That's still the request, not ChatGPT's answer. Copy the answer and try again.");
  }
}
