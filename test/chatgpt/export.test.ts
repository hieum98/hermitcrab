import { readFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { ExportError, readChatGPTExport } from "../../src/connectors/chatgpt/zip.ts";

const raw = readFileSync(new URL("../fixtures/chatgpt-conversations.json", import.meta.url), "utf8");
const all = JSON.parse(raw) as unknown[];
const zip = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v])));
const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return error instanceof ExportError ? error.code : `other: ${String(error)}`;
  }
  return "no error";
};
const chat = (id: string, words: string) => ({
  conversation_id: id, title: id, create_time: 1767225600, update_time: 1767225600, current_node: "a",
  mapping: { a: { id: "a", parent: null, message: { id: "a", author: { role: "user" }, content: { content_type: "text", parts: [words] } } } },
});

describe("claude-code-to-codex, R13: a ChatGPT export", () => {
  it("test_r13_one_file_and_three_parts_give_the_same", () => {
    const many = [...all, chat("x1", "one"), chat("x2", "two"), chat("x3", "three")];
    const whole = readChatGPTExport(zip({ "conversations.json": JSON.stringify(many) }));
    const parts = readChatGPTExport(zip({
      "conversations-000.json": JSON.stringify(many.slice(0, 2)),
      "conversations-001.json": JSON.stringify(many.slice(2, 5)),
      "conversations-002.json": JSON.stringify(many.slice(5)),
      "shared_conversations.json": "not json", "image.webp": new Uint8Array(500),
    }));
    expect(whole.chats.map((c) => c.id)).toEqual(["chatgpt:6795a1b2-0001", "chatgpt:6795a1b2-0002", "chatgpt:x1", "chatgpt:x2", "chatgpt:x3"]);
    expect(parts).toEqual(whole);
  });

  it("test_r13_custom_instructions_come_back_in_both_halves", () => {
    const got = readChatGPTExport(raw);
    expect(got.instructions).toEqual({ about: ["I'm a product designer in Vancouver."], answers: ["Be brief."] });
  });

  it("test_r13_saved_memories_written_in_chats_come_back", () => {
    expect(readChatGPTExport(raw).savedMemories).toHaveLength(1);
  });

  it("test_r13_a_thousand_chats_are_all_counted", () => {
    const got = readChatGPTExport(zip({ "conversations.json": JSON.stringify(Array.from({ length: 1000 }, (_, i) => chat(`c${i}`, `words ${i}`))) }));
    expect(got.chats).toHaveLength(1000);
    expect(got.skipped).toBe(0);
  });

  it("test_r13_errors_are_clear", () => {
    const good = zip({ "conversations.json": raw });
    expect(code(() => readChatGPTExport(good.subarray(0, good.length - 40)))).toBe("corrupt_zip");
    expect(code(() => readChatGPTExport(zip({ "photo.jpg": new Uint8Array(3) })))).toBe("bad_export");
    expect(code(() => readChatGPTExport(good, { maxBytes: 100 }))).toBe("too_large");
    expect(() => readChatGPTExport(good, { maxBytes: 100 })).toThrow(/100 bytes/);
  });
});
