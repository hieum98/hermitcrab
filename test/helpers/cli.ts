import { join } from "node:path";
import { run, type Choice, type Terminal } from "../../src/cli/run.ts";
import type { Contents, Fact } from "../../src/core/types.ts";
import { localStore } from "../../src/stores/local.ts";
import { home, type Tree } from "../helpers/homes.ts";

/** Which key to press for a question that matches. The first match counts. */
export type Answers = [RegExp, string][];
/** Says yes to everything, and picks this computer's version where two differ. */
export const YES: Answers = [[/Write these|Put back/, "y"], [/save all/, "a"], [/Which one stays/, "h"], [/What should stay/, "b"], [/Removed on this computer/, "k"]];

export interface Seen {
  code: number;
  said: string;
  asked: string[];
}

/** The one question at the end of the list. See self-check R14. */
export const LIST = /^Save (all of )?this/;

/**
 * A terminal that answers by itself and remembers everything it was shown. It goes through the groups first, where each is
 * asked about as the answers expect, and then says yes. Without a yes for Codex it only saves.
 */
export function robot(answers: Answers, interactive = true): Terminal & { said: string[]; asked: string[] } {
  const said: string[] = [];
  const asked: string[] = [];
  let walked = false;
  return {
    interactive, said, asked,
    say: (text) => void said.push(text),
    ask: async (question: string, choices: Choice[]) => {
      said.push(question, ...choices.map((c) => c.label));
      if (LIST.test(question)) {
        walked = !walked && choices.some((c) => c.key === "c");
        if (walked) return "c";
        return choices.some((c) => c.key === "o") && answers.find(([pattern]) => pattern.test("Write these changes to Codex?") || pattern.source.includes("Write"))?.[1] !== "y" ? "o" : "y";
      }
      asked.push(question);
      const key = answers.find(([pattern]) => pattern.test(question))?.[1];
      if (key === undefined) throw new Error(`Nobody expected this question: ${question}`);
      if (!choices.some((c) => c.key === key)) throw new Error(`"${key}" isn't an answer to: ${question} (${choices.map((c) => c.key).join()})`);
      return key;
    },
    write: async (question: string) => {
      throw new Error(`Nobody expected to write: ${question}`);
    },
  };
}

/** Runs Hermitcrab in this process, with a made-up home and a folder of its own. */
export async function crab(command: string, dir: string, answers: Answers = YES, more: { interactive?: boolean; env?: NodeJS.ProcessEnv; now?: string } = {}): Promise<Seen> {
  const terminal = robot(answers, more.interactive ?? true);
  const code = await run(command.split(" "), { home: dir, env: { HERMITCRAB_HOME: machine(dir), ...more.env }, platform: "linux", now: new Date(more.now ?? "2026-12-22T10:00:00Z"), terminal });
  return { code, said: terminal.said.join("\n"), asked: terminal.asked };
}

export const PORT = "port --from claude-code --to codex";
export const PULL = "pull --to codex";
export const machine = (dir: string): string => join(dir, ".hermitcrab-machine");
export const store = (dir: string) => localStore(join(machine(dir), "store"));
export const saved = (dir: string): Promise<Contents> => store(dir).read();
export const facts = async (dir: string, status: Fact["status"] = "active"): Promise<string[]> => (await saved(dir)).facts.filter((f) => f.status === status).map((f) => f.text).sort();

/** Where Claude Code keeps what it remembers in the project ~/app of this home. */
export const memoryFolder = (dir: string): string => `.claude/projects/${dir.replace(/[^A-Za-z0-9]/g, "-")}-app/memory`;
export const about = (...bullets: string[]): string => `---\nname: me\ndescription: About the user\ntype: user\n---\n${bullets.map((b) => `- ${b}\n`).join("")}`;

/** A home with a setup and this memory about the user. */
export async function withMemory(tree: Tree, ...bullets: string[]): Promise<string> {
  const dir = await home(tree);
  const { fill } = await import("../helpers/homes.ts");
  await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about(...bullets) });
  return dir;
}
