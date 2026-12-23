import { join } from "node:path";
import { expect } from "vitest";
import { run, type Choice } from "../../src/cli/run.ts";
import { machine } from "../claude-code-to-codex/cli.ts";

/** Where the real Codex stands, and node beside it. */
export const PATH = [new URL("../../node_modules/.bin", import.meta.url).pathname, join(process.execPath, ".."), "/usr/bin", "/bin"].join(":");

/** Presses these keys one after the other. What the user writes stands behind a colon. */
export async function press(command: string, dir: string, keys: string[], more: { interactive?: boolean; env?: NodeJS.ProcessEnv } = {}) {
  const said: string[] = [];
  const asked: { question: string; choices: Choice[] }[] = [];
  const left = [...keys];
  const code = await run(command.split(" "), {
    home: dir, env: { HERMITCRAB_HOME: machine(dir), ...more.env }, platform: "linux", now: new Date("2026-12-22T10:00:00Z"),
    terminal: {
      interactive: more.interactive ?? true,
      say: (text) => void said.push(text),
      ask: async (question, choices) => {
        asked.push({ question, choices });
        said.push(question);
        const key = left.shift();
        if (key === undefined || !choices.some((c) => c.key === key)) throw new Error(`"${key}" isn't an answer to: ${question}\n${choices.map((c) => c.key).join()}`);
        return key;
      },
      write: async (question) => {
        said.push(question);
        const text = left.shift() ?? "";
        if (!text.startsWith(":")) throw new Error(`Expected to write for: ${question}`);
        return text.slice(1);
      },
    },
  });
  expect(left).toEqual([]);
  return { code, said: said.join("\n"), asked };
}
