import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Chat } from "../connectors/chatgpt/types.ts";
import { chatAsFile } from "../connectors/chatgpt/whole.ts";
import { writeSafely } from "../machine/folder.ts";
import { HOW_TO_EXPORT, theExport } from "./chats.ts";
import type { Job } from "./push.ts";
import { sayReport } from "./report.ts";
import { askOr, writeOr } from "./terminal.ts";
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
  if (!asked && (yes || !terminal.interactive)) {
    terminal.say("Say which ones, with words from their titles: hermitcrab chats <words>");
    return true;
  }
  const picked = asked ? listed.slice(0, AT_ONCE) : pick(await writeOr(terminal, "Nothing was written.", "Which ones? Write their numbers, such as: 1, 4-6. An empty line ends it."), listed);
  const wanted = picked.length;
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
  // Mac and Windows take "Bread" and "bread" for one file.
  const taken = new Set((await readdir(into).catch(() => [])).map((name) => name.toLowerCase()));
  for (const chat of picked) {
    const { name, text } = await chatAsFile(chat);
    let free = name;
    // The same chat written again keeps its file.
    for (let n = 2; taken.has(free.toLowerCase()) && (paths.includes(join(into, free)) || (await readFile(join(into, free), "utf8").catch(() => null)) !== text); n++) free = name.replace(/\.md$/, ` ${n}.md`);
    taken.add(free.toLowerCase());
    await writeSafely(join(into, free), text);
    paths.push(join(into, free));
  }
  const cut = picked.filter((chat) => found.export.shortened.includes(chat.id)).length;
  const left = (asked ? fits.length : wanted) - picked.length;
  const link = `claude://cowork/new?q=${encodeURIComponent(PROMPT)}${paths.map((p) => `&file=${encodeURIComponent(p)}`).join("")}`;
  const isOpen = isApp && (await desktop.open(link));
  sayReport(terminal, [{ lines: [["Written", `${count(paths.length, "chat")}, both sides as text and without keys, in ${into}`], ...(cut > 0 ? [["Not whole", `${count(cut, "chat")} came without ${cut === 1 ? "its" : "their"} start in the export`] satisfies [string, string]] : []), ...(isOpen ? [["In Claude", "a new Cowork task has them attached. Write what you want and press Send."] satisfies [string, string]] : [])], needs: [...(folder || isOpen ? [] : ["Attach the files to a chat in Claude"]), ...(left > 0 ? [`${count(left, "chat")} ${left === 1 ? "is" : "are"} left, since ${AT_ONCE} go at a time. Pick them by more of their title.`] : [])] }]);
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
