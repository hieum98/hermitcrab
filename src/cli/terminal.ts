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

/**
 * Takes out control signs and invisible ones, so that text from a file can't move the cursor or hide itself, and anything
 * that looks like a key. Two invisible signs stay, because emoji and some languages need them.
 */
export const safe = (text: string): string => hideKeys(text.replace(/(?![\n\t\u200c\u200d])[\p{Cc}\p{Cf}\u2028\u2029]/gu, "\u00b7"));

/** The real terminal. */
export function terminal(input: NodeJS.ReadStream, output: NodeJS.WriteStream): Terminal {
  const line = () =>
    new Promise<string>((resolve, reject) => {
      const reader = createInterface({ input, terminal: false });
      const stop = () => finish(() => reject(new Stopped()));
      const finish = (then: () => void) => {
        process.off("SIGINT", stop);
        reader.removeAllListeners();
        reader.close();
        then();
      };
      process.once("SIGINT", stop);
      // A signal arrives a little later than the line, so an Enter right after Ctrl-C isn't taken for an answer.
      reader.once("line", (text) => setTimeout(() => finish(() => resolve(text)), 20));
      reader.once("close", stop);
    });
  return {
    interactive: Boolean(input.isTTY && output.isTTY),
    say: (text) => void output.write(`${text}\n`),
    ask: async (question: string, choices: Choice[]) => {
      const usual = choices.at(-1) as Choice;
      output.write(`\n${question}\n${choices.filter((c) => !c.quiet).map((c) => `  [${c.key}] ${c.label}${c === usual ? " (or press Enter)" : ""}`).join("\n")}\n`);
      for (;;) {
        output.write("> ");
        const key = (await line()).trim().toLowerCase();
        if (key === "") return usual.key;
        if (choices.some((c) => c.key === key)) return key;
        const numbers = choices.filter((c) => c.quiet).length;
        output.write(`Type one of these: ${[...choices.filter((c) => !c.quiet).map((c) => c.key), ...(numbers > 0 ? [`a number from 1 to ${numbers}`] : [])].join(", ")}.\n`);
      }
    },
    write: async (question: string, end = "") => {
      output.write(`\n${question}\n`);
      const lines: string[] = [];
      for (;;) {
        output.write("> ");
        const text = await line();
        if (text.trim() === end) return lines.join("\n");
        lines.push(text);
      }
    },
  };
}
