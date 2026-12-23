import { createInterface } from "node:readline";
import { hideKeys } from "../guard/keys.ts";
import type { Choice, Terminal } from "./run.ts";

/** The user stopped a run in the middle of a question. */
export class Stopped extends Error {
  constructor(message = "Stopped. Nothing was saved.") {
    super(message);
  }
}

/** Asks, and says what's true when the user stops right here. */
export const askOr = (terminal: Terminal, stopped: string, question: string, choices: Choice[]): Promise<string> =>
  terminal.ask(question, choices).catch((error: unknown) => {
    throw error instanceof Stopped ? new Stopped(`Stopped. ${stopped}`) : error;
  });

/** The same for writing. */
export const writeOr = (terminal: Terminal, stopped: string, question: string, end?: string): Promise<string> =>
  terminal.write(question, end).catch((error: unknown) => {
    throw error instanceof Stopped ? new Stopped(`Stopped. ${stopped}`) : error;
  });

/** Control signs and invisible ones, but for two that emoji and some languages need. */
export const UNSEEN = /(?![\n\t\u200c\u200d])[\p{Cc}\p{Cf}\u2028\u2029]/gu;

/**
 * Takes out control signs and invisible ones, so that text from a file can't move the cursor or hide itself, and anything
 * that looks like a key. Two invisible signs stay, because emoji and some languages need them.
 */
export const safe = (text: string): string => hideKeys(text.replace(UNSEEN, "\u00b7"));

/** After an empty line, the time in which more has to come for it to count as a paste. */
const PASTE = 150;

/** The real terminal. */
export function terminal(input: NodeJS.ReadStream, output: NodeJS.WriteStream): Terminal {
  /** Listens for lines while `use` runs. What's typed or pasted beyond that is dropped, so it can't answer a later question. */
  const listen = async <T>(use: (next: () => Promise<string>, more: () => Promise<boolean>) => Promise<T>): Promise<T> => {
    const reader = createInterface({ input, terminal: false });
    const lines: string[] = [];
    let [isStopped, isOver, wake] = [false, false, () => {}];
    const wait = (ms?: number) => new Promise<void>((resolve) => {
      wake = resolve;
      if (ms !== undefined) setTimeout(resolve, ms);
    });
    const stop = () => {
      isStopped = true;
      wake();
    };
    process.once("SIGINT", stop);
    reader.on("line", (text) => {
      lines.push(text);
      wake();
    });
    reader.once("close", () => {
      isOver = true;
      wake();
    });
    try {
      return await use(async () => {
        while (lines.length === 0 && !isStopped && !isOver) await wait();
        // A signal arrives a little later than the line, so an Enter right after Ctrl-C isn't taken for an answer.
        if (!isOver) await new Promise((resolve) => setTimeout(resolve, 20));
        const text = lines.shift();
        if (isStopped || text === undefined) throw new Stopped();
        return text;
      }, async () => {
        if (lines.length === 0 && !isOver) await wait(PASTE);
        return lines.length > 0;
      });
    } finally {
      process.off("SIGINT", stop);
      reader.removeAllListeners();
      reader.close();
    }
  };
  return {
    interactive: Boolean(input.isTTY && output.isTTY),
    say: (text) => void output.write(`${text}\n`),
    ask: async (question: string, choices: Choice[]) => {
      const usual = choices.at(-1) as Choice;
      output.write(`\n${question}\n${choices.filter((c) => !c.quiet).map((c) => `  [${c.key}] ${c.label}${c === usual ? " (or press Enter)" : ""}`).join("\n")}\n`);
      return listen(async (next) => { for (;;) {
        output.write("> ");
        const key = (await next()).trim().toLowerCase();
        if (key === "") return usual.key;
        if (choices.some((c) => c.key === key)) return key;
        const numbers = choices.filter((c) => c.quiet).length;
        output.write(`Type one of these: ${[...choices.filter((c) => !c.quiet).map((c) => c.key), ...(numbers > 0 ? [`a number from 1 to ${numbers}`] : [])].join(", ")}.\n`);
      } });
    },
    write: async (question: string, end = "") => {
      output.write(`\n${question}\n`);
      output.write("> ");
      return listen(async (next, more) => {
        const lines: string[] = [];
        for (;;) {
          const text = await next();
          // In a paste more follows at once, so an empty line in it is part of the text.
          if (text.trim() === end && (end !== "" || !(await more()))) {
            while (await more()) await next();
            return lines.join("\n");
          }
          lines.push(text);
        }
      });
    },
  };
}
