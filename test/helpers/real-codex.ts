import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const bin = new URL("../../node_modules/.bin/codex", import.meta.url).pathname;

/** Runs the real Codex program with a made-up home. It isn't signed in, so no model is ever called. */
export async function codex(home: string, args: string[]): Promise<string> {
  await mkdir(join(home, "work"), { recursive: true });
  const { stdout } = await promisify(execFile)(bin, args, {
    cwd: join(home, "work"),
    env: { PATH: process.env.PATH, HOME: home, TMPDIR: process.env.TMPDIR },
    maxBuffer: 1 << 26,
  });
  return stdout;
}

/** The text Codex would put in front of the model. */
export async function whatCodexSees(home: string): Promise<string> {
  const items = JSON.parse(await codex(home, ["debug", "prompt-input", "hello"])) as { content?: { text?: string }[] }[];
  return items.flatMap((item) => item.content ?? []).map((part) => part.text ?? "").join("\n");
}
