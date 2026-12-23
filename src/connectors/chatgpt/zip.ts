// Copied from foxpack (MIT, see NOTICE) and changed for Hermitcrab.
// A zip is read through its central directory, and only the chat files are inflated. Each one is
// inflated into a buffer of its declared size, so a header that lies cannot make it grow, and the
// declared sizes must fit in maxBytes.
import { unzipSync } from "fflate";
import { parseChatGPT } from "./parse.ts";
import { ExportError, type Chat, type ChatExport } from "./types.ts";

export * from "./types.ts";

export const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;

const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
// conversations.json, or conversations-000.json and on in a large export.
// Not shared_conversations.json, which holds only link stubs.
const CHAT_FILE = /^conversations(-\d+)?\.json$/;

const tooLarge = (maxBytes: number) => new ExportError("too_large", `The export holds more than ${maxBytes} bytes of chats. Raise the limit to read it.`);

function unzip(bytes: Uint8Array, maxBytes: number): [string, string][] {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (file) => {
        if (!CHAT_FILE.test(base(file.name))) return false;
        total += file.originalSize;
        if (total > maxBytes) throw tooLarge(maxBytes);
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ExportError) throw error;
    throw new ExportError("corrupt_zip", "The ZIP file is damaged or cut short. Download the export again.");
  }
  return Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).map(([path, data]) => [path, decode(data)]);
}

/** Node can't hold a text of more than about 512 MB. */
function decode(data: Uint8Array): string {
  try {
    return new TextDecoder().decode(data);
  } catch {
    throw new ExportError("too_large", "One file in the export is larger than 512 MB, which this version doesn't read.");
  }
}

/** Later copies of a chat win when they are newer. */
function dedupe(chats: Chat[]): Chat[] {
  const byId = new Map<string, Chat>();
  for (const chat of chats) {
    const old = byId.get(chat.id);
    if (!old || (chat.updatedAt ?? "") >= (old.updatedAt ?? "")) byId.set(chat.id, chat);
  }
  return [...byId.values()];
}

const isZip = (b: Uint8Array) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5) && (b[3] === 4 || b[3] === 6);

/** Reads a ChatGPT data export: the ZIP, or the conversations.json inside it. */
export function readChatGPTExport(input: Uint8Array | string, options: { maxBytes?: number } = {}): ChatExport {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  if (input.length > maxBytes) throw tooLarge(maxBytes);
  if (typeof input === "string") return parseChatGPT(input);
  if (!isZip(input)) return parseChatGPT(decode(input));
  const files = unzip(input, maxBytes);
  if (files.length === 0) throw new ExportError("bad_export", "The ZIP has no conversations.json. Is it a ChatGPT data export?");
  let odd = 0;
  const all = files.flatMap(([path, text]) => {
    try {
      const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
      if (Array.isArray(data)) return data as unknown[];
      odd++;
      return [];
    } catch {
      throw new ExportError("bad_export", `${base(path)} in the ZIP is not JSON.`);
    }
  });
  const parsed = parseChatGPT(all);
  return { ...parsed, chats: dedupe(parsed.chats), skipped: parsed.skipped + odd };
}
