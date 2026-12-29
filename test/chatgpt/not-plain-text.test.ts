// Chats that hold more than plain text.
import { describe, expect, it } from "vitest";
import { readChatGPTExport } from "../../src/connectors/chatgpt/zip.ts";

describe("claude-code-to-codex, F12: chats that are not plain text", () => {
  const node = (id: string, parent: string | null, content: unknown, role = "user") => ({ id, parent, message: { id, author: { role }, content } });
  it("test_r13_spoken_words_come_back", () => {
    const got = readChatGPTExport(JSON.stringify([{ conversation_id: "v", current_node: "a", mapping: { a: node("a", null, { content_type: "multimodal_text", parts: [{ content_type: "audio_transcription", text: "I live by the sea.", direction: "in" }, { content_type: "audio_asset_pointer" }] }) } }]));
    expect(got.chats[0]?.messages.map((m) => m.text)).toEqual(["I live by the sea."]);
  });

  it("test_r13_a_chat_with_a_missing_start_keeps_the_rest", () => {
    const got = readChatGPTExport(JSON.stringify([{ conversation_id: "m", current_node: "b", mapping: { b: node("b", "gone", { content_type: "text", parts: ["Still here."] }) } }]));
    expect(got.chats[0]?.messages.map((m) => m.text)).toEqual(["Still here."]);
    expect(got.shortened).toEqual(["chatgpt:m"]);
  });

  it("test_r13_a_long_message_stays_whole", () => {
    const got = readChatGPTExport(JSON.stringify([{ conversation_id: "l", current_node: "a", mapping: { a: node("a", null, { content_type: "text", parts: ["a".repeat(30_000)] }) } }]));
    expect(got.shortened).toEqual([]);
    expect(got.chats[0]?.messages[0]?.text).toHaveLength(30_000);
  });
});
