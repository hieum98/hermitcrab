import { join } from "node:path";
import type { Chat } from "../connectors/chatgpt/types.ts";
import { chatAsFile } from "../connectors/chatgpt/whole.ts";
import { writeSafely } from "../machine/folder.ts";
import { HOW_TO_EXPORT, theExport } from "./chats.ts";
import type { Job } from "./push.ts";
import { sayReport } from "./report.ts";
import { askOr } from "./terminal.ts";
import { count, oneLine } from "./words.ts";

/** How many chats are listed, and how many go to Claude in one go. */
const [LISTED, AT_ONCE] = [30, 20];
const PROMPT = "I attached chats I had with ChatGPT. Read them, and use them as background for what I ask next.";

/** Whole chats as files, for the ones the user picks, attached to a new Cowork task in Claude's app. Returns whether something waits for the user. */
export async function wholeChats(job: Job, words: string[], { file: folder, export: path }: { file?: string; export?: string }): Promise<boolean> {
  const { terminal, home, dry, yes, desktop } = job;
  const found = await theExport(job, path);
  if (!found) {
    terminal.say(`There's no ChatGPT export in your Downloads folder.\n${HOW_TO_EXPORT}`);
    return true;
  }
  const time = (chat: Chat) => chat.updatedAt ?? chat.createdAt ?? "";
  const asked = words.join(" ").toLowerCase();
  const fits = found.export.chats.filter((chat) => chat.title.toLowerCase().includes(asked)).sort((a, b) => time(b).localeCompare(time(a)));
  if (fits.length === 0) {
    terminal.say(asked ? `No chat has "${asked}" in its title. Nothing was written.` : "The export holds no chats. Nothing was written.");
    return true;
  }
  const listed = fits.slice(0, LISTED);
  terminal.say([`${found.name}: ${count(fits.length, "chat")}${asked ? ` with "${asked}" in the title` : ""}, newest first:`, ...listed.map((chat, n) => `  ${String(n + 1).padStart(2)}  ${time(chat).slice(0, 10)}  ${oneLine(chat.title)} (${count(chat.messages.length, "message")})`), ...(fits.length > LISTED ? [`  ... and ${fits.length - LISTED} more. To find one: hermitcrab chats <words from its title>`] : [])].join("\n"));
  if (dry) return true;
  const picked = asked || yes ? listed.slice(0, AT_ONCE) : pick(await terminal.write("Which ones? Write their numbers, such as: 1, 4-6. An empty line ends it."), listed);
  if (picked.length === 0) {
    terminal.say("None picked. Nothing was written.");
    return false;
  }
  const isApp = !folder && (await desktop.hasClaudeApp());
  if (!folder && !yes) {
    const what = count(picked.length, "chat");
    const key = await askOr(terminal, "Nothing was written.", isApp ? `Write ${what} as files, and open Claude with them attached?` : `Write ${what} as files?`, [{ key: "y", label: "yes" }, { key: "n", label: "no" }]);
    if (key === "n") return false;
  }
  const into = folder ?? join(home, "Downloads", "hermitcrab-chats");
  const paths: string[] = [];
  for (const chat of picked) {
    const { name, text } = await chatAsFile(chat);
    let free = join(into, name);
    for (let n = 2; paths.includes(free); n++) free = join(into, name.replace(/\.md$/, ` ${n}.md`));
    await writeSafely(free, text);
    paths.push(free);
  }
  const link = `claude://cowork/new?q=${encodeURIComponent(PROMPT)}${paths.map((p) => `&file=${encodeURIComponent(p)}`).join("")}`;
  const isOpen = isApp && (await desktop.open(link));
  sayReport(terminal, [{ lines: [["Written", `${count(paths.length, "chat")}, whole and without keys, in ${into}`], ...(isOpen ? [["In Claude", "a new Cowork task has them attached. Write what you want and press Send."] satisfies [string, string]] : [])], needs: folder || isOpen ? [] : ["Attach the files to a chat in Claude"] }]);
  return false;
}

/** The numbers the user wrote, as chats. */
function pick(text: string, chats: Chat[]): Chat[] {
  const numbers = [...text.matchAll(/(\d+)(?:\s*-\s*(\d+))?/g)].flatMap(([, from, to]) => {
    const [a, b] = [Number(from), Math.min(Number(to ?? from), chats.length)];
    return Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  });
  return [...new Set(numbers)].flatMap((n) => chats[n - 1] ?? []).slice(0, AT_ONCE);
}
