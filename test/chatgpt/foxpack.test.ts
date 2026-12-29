// foxpack's own tests for its ChatGPT parser and ZIP reader (MIT, see NOTICE).
// Changed only where our copy has other names: chats, ExportError, and no Claude or Gemini.
import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { ExportError, readChatGPTExport } from "../../src/connectors/chatgpt/zip.ts";

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");
const parse = (value: unknown) => readChatGPTExport(typeof value === "string" ? value : JSON.stringify(value));
const zip = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v])));
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof ExportError ? error.code : String(error);
  }
  return "no error";
};

const createdAt = (create_time: unknown) =>
  parse([{ conversation_id: "x", current_node: "a", create_time, mapping: { a: { id: "a", parent: null, message: null } } }]).chats[0]?.createdAt;

describe("claude-code-to-codex, parseChatGPT", () => {
  const parsed = parse(fixture("chatgpt-conversations.json"));
  const [lisbon, sam] = parsed.chats;

  it("P1: refuses text that is not JSON and JSON of the wrong shape", () => {
    expect(code(() => parse("{nope"))).toBe("bad_export");
    expect(code(() => parse({ mapping: {} }))).toBe("bad_export");
    expect(code(() => parse([{ uuid: "a claude chat", chat_messages: [] }]))).toBe("bad_export");
  });

  it("P2: skips a broken conversation and keeps the others", () => {
    expect(parsed.chats.map((c) => c.id)).toEqual(["chatgpt:6795a1b2-0001", "chatgpt:6795a1b2-0002"]);
    expect(parsed.skipped).toBe(2);
  });

  it("P3: keeps only the branch that ends at current_node, root first", () => {
    expect(lisbon?.messages.map((m) => m.id)).toEqual(["n1", "n4", "n5"]);
    expect(JSON.stringify(lisbon)).not.toContain("OLD BRANCH");
  });

  it("P3: with no current_node, follows the last child from the root", () => {
    const mapping = {
      r: { id: "r", parent: null, children: ["a", "b"], message: null },
      a: { id: "a", parent: "r", children: [], message: { id: "a", author: { role: "user" }, content: { content_type: "text", parts: ["old"] } } },
      b: { id: "b", parent: "r", children: [], message: { id: "b", author: { role: "user" }, content: { content_type: "text", parts: ["new"] } } },
    };
    expect(parse([{ conversation_id: "x", mapping }]).chats[0]?.messages.map((m) => m.text)).toEqual(["new"]);
  });

  it("P4: stops at a cycle", () => {
    expect(sam?.messages.map((m) => m.text)).toEqual(["Call me Sam.", "Sure, Sam."]);
  });

  it("P5: drops system, hidden, tool and image parts", () => {
    expect(lisbon?.messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(lisbon?.messages[2]?.text).toBe("I'm allergic to shellfish, so skip seafood places.");
    expect(JSON.stringify(parsed)).not.toMatch(/web results|search\(|file-service/);
  });

  it("P6: turns epoch seconds into ISO and a bad time into null", () => {
    expect(lisbon?.createdAt).toBe("2026-01-01T00:00:00.123Z");
    expect(lisbon?.messages[0]?.createdAt).toBe("2026-01-01T00:00:01.000Z");
    expect(sam?.createdAt).toBeNull();
    expect(sam?.updatedAt).toBeNull();
    expect(sam?.title).toBe("Untitled");
  });

  it("P6: a time before 2001 or not finite becomes null", () => {
    expect([0, -5, "1970-01-01T00:00:00Z", 1e15].map(createdAt)).toEqual([null, null, null, null]);
  });

  it("P13: keeps a huge message whole", () => {
    const huge = "a".repeat(30_000);
    const [c] = parse([{ conversation_id: "x", current_node: "a", mapping: { a: { id: "a", parent: null, message: { id: "a", author: { role: "user" }, content: { content_type: "text", parts: [huge] } } } } }]).chats;
    expect(c?.messages[0]?.text.length).toBe(30_000);
  });
});

describe("claude-code-to-codex, memories inside exports", () => {
  it("P16: reads ChatGPT memory writes (bio) from every branch, with their chat and date", () => {
    expect(parse(fixture("chatgpt-conversations.json")).savedMemories).toEqual([
      { text: "User prefers aisle seats.", chatId: "chatgpt:6795a1b2-0001", date: "2026-01-01T00:00:05.500Z" },
    ]);
  });

  it("P17: reads custom instructions once, though they repeat in every chat", () => {
    expect(parse(fixture("chatgpt-conversations.json")).instructions.about).toEqual(["I'm a product designer in Vancouver."]);
  });
});

describe("claude-code-to-codex, reading the ZIP", () => {
  it("Z1: a corrupt or cut zip throws corrupt_zip", () => {
    const good = zip({ "conversations.json": fixture("chatgpt-conversations.json") });
    expect(code(() => readChatGPTExport(good.subarray(0, good.length - 40)))).toBe("corrupt_zip");
    const noise = new Uint8Array([0x50, 0x4b, 3, 4, 9, 9, 9, 9, 9, 9]);
    expect(code(() => readChatGPTExport(noise))).toBe("corrupt_zip");
  });
  it("Z2: stops a zip bomb from its declared size, before it inflates", () => {
    const bomb = zip({ "conversations.json": new Uint8Array(5_000_000) });
    expect(bomb.length).toBeLessThan(10_000);
    expect(code(() => readChatGPTExport(bomb, { maxBytes: 1_000_000 }))).toBe("too_large");
  });
  it("Z2: a header that lies about the size cannot make the file grow", () => {
    const bytes = zip({ "conversations.json": `[${'{"x":1},'.repeat(10_000)}{"x":1}]` });
    const view = new DataView(bytes.buffer, bytes.byteOffset);
    const central = bytes.findLastIndex((_, i) => i + 4 <= bytes.length && view.getUint32(i, true) === 0x02014b50);
    view.setUint32(central + 24, 10, true);
    expect(code(() => readChatGPTExport(bytes))).toMatch(/bad_export|corrupt_zip/);
  });
  it("Z3: a zip with no export file names what it looked for", () => {
    const other = zip({ "photo.jpg": new Uint8Array([1, 2, 3]) });
    expect(() => readChatGPTExport(other)).toThrow(/no conversations\.json/);
  });
  it("Z5: reads only the export files, and merges ChatGPT shards", () => {
    const shards = JSON.parse(fixture("chatgpt-conversations.json")) as unknown[];
    const parsed = readChatGPTExport(zip({
      "conversations-000.json": JSON.stringify(shards.slice(0, 1)),
      "conversations-001.json": JSON.stringify(shards.slice(1)),
      "shared_conversations.json": "not json at all",
      "dalle-generations/file-1.webp": new Uint8Array(1000),
    }));
    expect(parsed.chats.map((c) => c.id)).toEqual(["chatgpt:6795a1b2-0001", "chatgpt:6795a1b2-0002"]);
    expect(parsed.savedMemories).toHaveLength(1);
  });
  it("Z7: a JSON file larger than maxBytes is refused before it parses", () => {
    expect(code(() => readChatGPTExport("[" + " ".repeat(2000) + "]", { maxBytes: 1000 }))).toBe("too_large");
    expect(code(() => readChatGPTExport(new Uint8Array(2000), { maxBytes: 1000 }))).toBe("too_large");
  });
});
