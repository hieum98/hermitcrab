import { takeOutKeys } from "../../guard/scanner.ts";
import type { Chat } from "./types.ts";

/** One chat as a Markdown file: both sides and nothing cut, but without keys. */
export async function chatAsFile(chat: Chat): Promise<{ name: string; text: string }> {
  const day = (chat.updatedAt ?? chat.createdAt ?? "").slice(0, 10);
  const title = chat.title.replace(/\s+/g, " ").trim();
  const name = [day, title.replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60).toWellFormed().replace(/\uFFFD/g, "").trim() || "chat"].filter(Boolean).join(" ");
  const text = [`# ${title}`, `A chat with ChatGPT${day ? `, last changed on ${day}` : ""}.`, ...chat.messages.flatMap((m) => [m.role === "user" ? "## You" : "## ChatGPT", m.text])].join("\n\n");
  return { name: `${name}.md`, text: `${await takeOutKeys(text)}\n` };
}
