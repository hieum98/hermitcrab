import { mkdir, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { fill, home, type Tree } from "../claude-code-to-codex/homes.ts";

export interface Talk {
  id: string;
  title?: string;
  /** "you: ..." or "ai: ...", in turn. */
  says: string[];
  date?: string;
}
const seconds = (date: string) => Date.parse(date) / 1000;

/** One chat as ChatGPT's export writes it. */
export function talk({ id, title = id, says, date = "2026-03-04T10:00:00Z" }: Talk): Record<string, unknown> {
  const mapping: Record<string, unknown> = { root: { id: "root", parent: null, message: null } };
  says.forEach((line, n) => {
    const [, who, text] = /^(you|ai|bio): ([\s\S]*)$/.exec(line) ?? [];
    mapping[`m${n}`] = { id: `m${n}`, parent: n === 0 ? "root" : `m${n - 1}`, message: { id: `m${n}`, author: { role: who === "you" ? "user" : "assistant" }, recipient: who === "bio" ? "bio" : "all", create_time: seconds(date) + n, content: { content_type: "text", parts: [text] } } };
  });
  return { conversation_id: id, title, create_time: seconds(date), update_time: seconds(date), current_node: says.length > 0 ? `m${says.length - 1}` : "root", mapping };
}

export const zipped = (files: Record<string, unknown>): Uint8Array => zipSync(Object.fromEntries(Object.entries(files).map(([name, value]) => [name, strToU8(typeof value === "string" ? value : JSON.stringify(value))])));

/** Puts an export into the Downloads folder. */
export async function download(dir: string, talks: Talk[], name = "export.zip", age = 0): Promise<string> {
  const path = join(dir, "Downloads", name);
  await mkdir(join(dir, "Downloads"), { recursive: true });
  await writeFile(path, zipped({ "conversations.json": talks.map(talk), "chat.html": "<html></html>", "user.json": { email: "someone@example.com" } }));
  const time = new Date(Date.now() - age * 1000);
  await utimes(path, time, time);
  return path;
}
export async function withChats(talks: Talk[], tree: Tree = {}): Promise<string> {
  const dir = await home(tree);
  await download(dir, talks);
  return dir;
}

/**
 * A made-up Claude Code. `answer` is the body of a function (text, n) that gives its answer: an object, or a text.
 * Every request it gets is kept, with the arguments it was started with.
 */
export async function madeUpClaude(dir: string, answer: string): Promise<{ env: NodeJS.ProcessEnv; requests(): Promise<{ args: string[]; text: string; cwd: string }[]> }> {
  const kept = join(dir, "requests");
  await mkdir(kept, { recursive: true });
  await fill(dir, { "bin/claude": { run: `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "auth") process.exit(0);
const text = fs.readFileSync(0, "utf8");
const n = fs.readdirSync(${JSON.stringify(kept)}).length;
fs.writeFileSync(${JSON.stringify(kept)} + "/" + String(n).padStart(3, "0") + "-" + process.pid, JSON.stringify({ args, text, cwd: process.cwd() }));
const chats = [...text.matchAll(/^CHAT (\\S+).*\\n([\\s\\S]*?)(?=^CHAT |^END)/gm)].map((m) => ({ id: m[1], text: m[2] }));
const got = ((text, n, chats) => { ${answer} })(text, n, chats);
if (got === null) process.exit(1);
console.log(JSON.stringify({ type: "result", is_error: false, result: typeof got === "string" ? got : JSON.stringify(got) }));
` } });
  return {
    env: { PATH: `${dir}/bin:/usr/bin:/bin` },
    requests: async () => Promise.all((await readdir(kept)).sort().map(async (name) => JSON.parse(await readFile(join(kept, name), "utf8")) as { args: string[]; text: string; cwd: string })),
  };
}
