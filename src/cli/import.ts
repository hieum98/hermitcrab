import type { Contents } from "../core/types.ts";
import { gatherChats, HOW_TO_EXPORT, type Given } from "./chats.ts";
import { refuse } from "./move.ts";
import type { Job } from "./push.ts";
import { review, showList, type Answers, type Draft } from "./review.ts";
import { count } from "./words.ts";

interface Found extends Draft {
  contents: Contents;
  saved: number;
  leftOut: number;
}

/** From a ChatGPT export to accepted facts in the store: one list, one yes, and a report. Returns whether something waits for the user. */
export async function importChats(job: Job, given: Given): Promise<boolean> {
  const { terminal, dry, store, yes } = job;
  const now = await store.read();
  if (now.clashes.length > 0 || now.factClashes) {
    terminal.say("Two computers changed the same things in your store. Nothing was read. Choose between them first with: hermitcrab push");
    return true;
  }
  const askForList = async () => {
    if (terminal.interactive && !dry && given.paste) return terminal.write('Paste ChatGPT\'s list of what it remembers about you, one thing on each line. An empty line ends it. To get the list, ask ChatGPT: "List everything you remember about me, one per line, word for word."');
    terminal.say(`There's no ChatGPT export in your Downloads folder.\n${HOW_TO_EXPORT}\nTo start right away with what ChatGPT remembers about you: hermitcrab import chatgpt --paste`);
    return null;
  };
  const chats = await gatherChats(job, given, now, askForList);
  if (!chats) return true;

  const make = async (answers: Answers): Promise<Found> => ({ ...chats.draft(answers), show: () => {}, print: "", question: "Save this? To change a line, type its number.", canSaveOnly: false });
  let last = await make(new Map());
  if (!chats.open) terminal.say("There's nothing new in it.");
  else if (dry) {
    showList(last.decisions, new Map(), terminal);
    return true;
  } else {
    const { draft, key } = await review(make, terminal, refuse, yes, new Map(), last);
    if (key === "n") {
      terminal.say("Nothing was saved. What was found is kept on this computer until you decide: run this again.");
      return false;
    }
    last = draft;
  }
  if (dry) return false;
  await chats.save(last.contents);
  if (chats.open || chats.waiting.length > 0) {
    const line = (name: string, text: string) => `  ${`${name}:`.padEnd(12)}${text}`;
    terminal.say([
      "\nReport",
      line("Saved", last.saved > 0 ? `${count(last.saved, "fact")}, each with your own words behind it` : "nothing"),
      ...(last.leftOut > 0 ? [line("Left out", count(last.leftOut, "thing"))] : []),
      ...(chats.waiting.length > 0 ? [`  Needs you:\n${chats.waiting.map((text) => `    - ${text}`).join("\n")}`] : [line("Needs you", "nothing")]),
      ...(last.saved > 0 ? ["  To bring them to Codex: hermitcrab pull --to codex"] : []),
    ].join("\n"));
  }
  return chats.waiting.length > 0;
}
