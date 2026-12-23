import type { Choice, Terminal } from "./run.ts";
import { askOr, UNSEEN, writeOr } from "./terminal.ts";

// One list with a suggested answer on each line, and one yes for all of it.

/** Something the user can decide about. */
export interface Decision {
  /** Stays the same when the draft is made again. */
  id: string;
  group: string;
  name: string;
  lines: string[];
  question: string;
  /** The last one changes nothing. "t" lets the user write. */
  choices: Choice[];
  suggested: string;
  /** Asked for the whole group at once, for whoever goes through the groups. */
  all: { question: string; choices: Choice[] };
}
export interface Answer {
  key: string;
  words?: string;
}
export type Answers = Map<string, Answer>;

/** What would happen with the answers so far. Made afresh each time, so that an answer can be changed. */
export interface Draft {
  decisions: Decision[];
  /** Shows what would be written, in full. */
  show(): void;
  /** Tells one result from another, so that it's shown again only when it changed. */
  print: string;
  /** The question at the end, when there's nothing in the list. */
  question: string;
  /** Whether saving without writing is something else than doing both. */
  canSaveOnly: boolean;
}

/** What the user's own words may not be, and why. Null: they're fine. */
export type Refuse = (words: string) => Promise<string | null>;

export const answerOf = (answers: Answers, decision: Decision): Answer => answers.get(decision.id) ?? { key: decision.suggested };

const labelOf = (decision: Decision, { key, words }: Answer) => (words === undefined ? (decision.choices.find((c) => c.key === key)?.label ?? key) : `your own words: "${words.replace(/\s+/g, " ")}"`);

/** The list, in its groups. Only an answer that isn't plain from the group is named. */
export function showList(decisions: Decision[], answers: Answers, terminal: Terminal): void {
  const width = String(decisions.length).length;
  for (const group of new Set(decisions.map((d) => d.group))) {
    const lines = decisions.flatMap((d, n) => {
      if (d.group !== group) return [];
      const answer = answerOf(answers, d);
      const told = answer.key === "y" ? "" : `  -> ${labelOf(d, answer)}`;
      return [`  ${String(n + 1).padStart(width)}  ${d.name}${told}`, ...d.lines.map((line) => `      ${line}`)];
    });
    terminal.say(`\n${group}:\n${lines.join("\n")}`);
  }
}

async function askOne(decision: Decision, answers: Answers, terminal: Terminal, refuse: Refuse, stopped: string): Promise<void> {
  for (;;) {
    const key = await askOr(terminal, stopped, decision.question, decision.choices);
    if (key !== "t") return void answers.set(decision.id, { key });
    const words = (await writeOr(terminal, stopped, "Write or paste it. An empty line ends it.")).replace(UNSEEN, "").trim();
    if (!words) return;
    const no = await refuse(words);
    if (no === null) return void answers.set(decision.id, { key, words });
    terminal.say(no);
  }
}

async function goThrough(decisions: Decision[], answers: Answers, terminal: Terminal, refuse: Refuse, stopped: string): Promise<void> {
  for (const group of new Set(decisions.map((d) => d.group))) {
    const mine = decisions.filter((d) => d.group === group);
    const [first] = mine;
    if (!first) continue;
    const all = await askOr(terminal, stopped, first.all.question, first.all.choices);
    for (const decision of mine) {
      if (all === "c") await askOne(decision, answers, terminal, refuse, stopped);
      else answers.set(decision.id, { key: all === "a" ? decision.suggested : all });
    }
  }
}

/** Shows a draft and asks until the user takes it, saves only, or stops. Returns the draft that was shown last. */
export async function review<T extends Draft>(make: (answers: Answers) => Promise<T>, terminal: Terminal, refuse: Refuse, yes: boolean, answers: Answers = new Map(), first?: T, stopped = "Nothing was saved or written."): Promise<{ draft: T; key: "y" | "o" | "n" }> {
  let draft = first ?? (await make(answers));
  showList(draft.decisions, answers, terminal);
  draft.show();
  for (;;) {
    if (yes) return { draft, key: "y" };
    const { decisions } = draft;
    const before = JSON.stringify(decisions.map((d) => answerOf(answers, d)));
    const key = await askOr(terminal, stopped, draft.question, [
      { key: "y", label: decisions.length > 0 ? "yes, all as shown" : "yes, after a backup" },
      ...(decisions.length > 0 ? [{ key: "c", label: "go through the groups" }] : []),
      ...decisions.map((_, n): Choice => ({ key: String(n + 1), label: "change this line", quiet: true })),
      ...(draft.canSaveOnly ? [{ key: "o", label: "only save, and don't write to Codex" }] : []),
      { key: "n", label: "no, change nothing" },
    ]);
    if (key === "y" || key === "o" || key === "n") return { draft, key };
    const picked = decisions[Number(key) - 1];
    if (picked) terminal.say(`\n${[picked.name, ...picked.lines.map((line) => `    ${line}`)].join("\n")}`);
    if (picked) await askOne(picked, answers, terminal, refuse, stopped);
    else await goThrough(decisions, answers, terminal, refuse, stopped);
    const next = await make(answers);
    const after = JSON.stringify(decisions.map((d) => answerOf(answers, d)));
    if (picked) terminal.say(`${picked.name}  -> ${labelOf(picked, answerOf(answers, picked))}`);
    // An answer can change the list itself, for example when a line that doesn't fit is no longer saved.
    if ((!picked && after !== before) || next.decisions.map((d) => d.id).join("\n") !== decisions.map((d) => d.id).join("\n")) showList(next.decisions, answers, terminal);
    if (next.print !== draft.print) next.show();
    draft = next;
  }
}
