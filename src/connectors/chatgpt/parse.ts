// Copied from foxpack (MIT, see NOTICE) and changed for Hermitcrab.
// ChatGPT data export: conversations.json, an array of conversations. Each
// one holds its messages as a tree in `mapping` (edits and regenerations
// make branches). The branch the user last saw ends at `current_node`, so
// the parser walks from there up to the root (P3).
import { MAX_MESSAGE_CHARS, clip, isObject, readJson, str, toIso, type Json } from "./common.ts";
import { ExportError, type Chat, type ChatExport, type ChatMessage, type SavedMemory } from "./types.ts";

// Content types that hold what a person or the model said. Code, tool
// output, browsing, custom instructions and reasoning are left out (P5).
const TEXT_TYPES = new Set(["text", "multimodal_text"]);

function toMessage(node: Json): ChatMessage | null {
  const m = node.message;
  if (!isObject(m) || !isObject(m.author) || !isObject(m.content)) return null;
  const role = m.author.role;
  if (role !== "user" && role !== "assistant") return null;
  if (isObject(m.metadata) && m.metadata.is_visually_hidden_from_conversation === true) return null;
  // An assistant message to a tool (recipient "python", "browser", ...) is a tool call.
  if (m.recipient !== undefined && m.recipient !== "all") return null;
  if (!TEXT_TYPES.has(str(m.content.content_type))) return null;
  const parts = Array.isArray(m.content.parts) ? m.content.parts : [];
  // Image and file parts are objects; only text parts are kept.
  // A spoken message is an object too, with its words in `text`.
  const words = parts.flatMap((p) => (typeof p === "string" ? [p] : isObject(p) && p.content_type === "audio_transcription" ? [str(p.text)] : []));
  const text = clip(words.join("\n"));
  if (!text) return null;
  return { id: str(m.id) || str(node.id), role, text, createdAt: toIso(m.create_time) };
}

/** The leaf at the end of the newest child at each step from the root. */
function lastLeaf(mapping: Json): string {
  let cursor = Object.keys(mapping).find((k) => isObject(mapping[k]) && !mapping[k].parent) ?? "";
  const seen = new Set<string>();
  for (;;) {
    const node = mapping[cursor];
    const children = isObject(node) && Array.isArray(node.children) ? node.children : [];
    const next = str(children.at(-1));
    if (!next || seen.has(next) || !isObject(mapping[next])) return cursor;
    seen.add(cursor);
    cursor = next;
  }
}

function toConversation(value: unknown, shortened: Set<string>): Chat | null {
  if (!isObject(value) || !isObject(value.mapping)) return null;
  const id = str(value.conversation_id) || str(value.id);
  const mapping = value.mapping;
  // current_node can be missing: then follow the last child from the root.
  let cursor = str(value.current_node) || lastLeaf(mapping);
  if (!id || !isObject(mapping[cursor])) return null;
  const seen = new Set<string>();
  const branch: ChatMessage[] = [];
  // Walk up to the root. A node seen before means a cycle: stop (P4).
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const node = mapping[cursor];
    if (!isObject(node)) {
      // A parent that is not in the mapping (P2): keep what can be reached, if there's anything.
      if (branch.length === 0) return null;
      shortened.add(`chatgpt:${id}`);
      break;
    }
    const message = toMessage(node);
    if (message) branch.push(message);
    if (message?.text.length === MAX_MESSAGE_CHARS + 1) shortened.add(`chatgpt:${id}`);
    cursor = str(node.parent);
  }
  return {
    id: `chatgpt:${id}`,
    title: str(value.title).trim() || "Untitled",
    createdAt: toIso(value.create_time),
    updatedAt: toIso(value.update_time),
    messages: branch.toReversed(),
  };
}

const textOf = (content: Json): string =>
  Array.isArray(content.parts) ? content.parts.filter((p): p is string => typeof p === "string").join("\n") : str(content.text);

/**
 * Memories that hide inside the chats. The export has no list of saved
 * memories, but each write to memory is a message to the "bio" tool, and
 * custom instructions ride along in message metadata: what the user said
 * about themselves, and how they want answers. All are read from every node, not only the current branch: a write on an
 * old branch still happened.
 */
function notes(item: Json, chatId: string, about: Set<string>, answers: Set<string>): SavedMemory[] {
  const found: SavedMemory[] = [];
  for (const node of Object.values(isObject(item.mapping) ? item.mapping : {})) {
    const m = isObject(node) ? node.message : null;
    if (!isObject(m)) continue;
    if (m.recipient === "bio" && isObject(m.author) && m.author.role === "assistant" && isObject(m.content)) {
      for (const line of textOf(m.content).split("\n")) {
        const text = line.trim();
        if (text) found.push({ text, chatId, date: toIso(m.create_time) });
      }
    }
    const context = isObject(m.metadata) ? m.metadata.user_context_message_data : null;
    const aboutUser = isObject(context) ? str(context.about_user_message).trim() : "";
    if (aboutUser) about.add(clip(aboutUser));
    const howToAnswer = isObject(context) ? str(context.about_model_message).trim() : "";
    if (howToAnswer) answers.add(clip(howToAnswer));
  }
  return found;
}

/** Parses ChatGPT conversations.json (text or parsed JSON). Throws `bad_export` for the wrong shape. */
export function parseChatGPT(contents: unknown): ChatExport {
  const data = readJson(contents);
  if (!Array.isArray(data)) throw new ExportError("bad_export", "The ChatGPT file must be conversations.json: an array of conversations with a mapping.");
  if (data.length > 0 && !data.some((c) => isObject(c) && "mapping" in c)) {
    throw new ExportError("bad_export", "This is not a ChatGPT export: no conversation has a mapping.");
  }
  const chats: Chat[] = [];
  const savedMemories: SavedMemory[] = [];
  const about = new Set<string>();
  const answers = new Set<string>();
  const shortened = new Set<string>();
  let skipped = 0;
  for (const item of data) {
    const conversation = toConversation(item, shortened);
    if (conversation && isObject(item)) {
      chats.push(conversation);
      savedMemories.push(...notes(item, conversation.id, about, answers));
    } else skipped++;
  }
  // Custom instructions repeat in every chat, so each distinct text comes back once.
  return { chats, savedMemories, instructions: { about: [...about], answers: [...answers] }, skipped, shortened: [...shortened] };
}
