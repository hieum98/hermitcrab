// Whole chats as files.
import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { chatAsFile } from "../../src/connectors/chatgpt/whole.ts";
import { readChatGPTExport } from "../../src/connectors/chatgpt/zip.ts";
import { type Talk, talk, withChats } from "../helpers/chats.ts";
import { madeUpDesktop } from "../helpers/desktop.ts";
import { fill, home, KEY } from "../helpers/homes.ts";
import { press } from "../helpers/press.ts";

const none = { PATH: "/usr/bin:/bin" };

describe("chat-sync, R12: whole chats", () => {
  const long = `The start. ${"word ".repeat(9000)}The very end.`;
  const talks: Talk[] = [{ id: "a", title: "Trip to Norway / plan", says: [`you: ${long}`, `ai: Take the train. ${KEY}`] }, { id: "b", title: "Bread", says: ["you: How long?", "ai: An hour."], date: "2025-01-01T00:00:00Z" }];

  it("test_r12_a_picked_chat_is_whole_and_attached", async () => {
    const dir = await withChats(talks);
    const desk = await madeUpDesktop(dir);
    const got = await press("chats norway", dir, ["y"], { env: desk.env });
    expect(got.code).toBe(0);
    const [link] = await desk.links();
    expect(link).toMatch(/^claude:\/\/cowork\/new\?/);
    const [path, ...more] = new URL(link ?? "").searchParams.getAll("file");
    expect(more).toEqual([]);
    const text = await readFile(path ?? "", "utf8");
    expect(text).toContain(long);
    expect(text).toContain("Take the train.");
    expect(text).not.toContain(KEY);
  });

  it("test_r12_picked_from_the_list", async () => {
    const dir = await withChats(talks);
    const desk = await madeUpDesktop(dir);
    const got = await press("chats", dir, [":1-2", "y"], { env: desk.env });
    expect(got.said).toMatch(/1 {2}.*Trip to Norway[\s\S]*2 {2}.*Bread/);
    expect(new URL((await desk.links())[0] ?? "").searchParams.getAll("file")).toHaveLength(2);
  });

  it("test_r12_file_only_writes", async () => {
    const dir = await withChats(talks);
    const desk = await madeUpDesktop(dir);
    await press(`chats bread --file ${dir}/out`, dir, [], { env: desk.env });
    expect(await readdir(join(dir, "out"))).toHaveLength(1);
    expect(await desk.links()).toEqual([]);
    await expect(access(join(dir, "Downloads/hermitcrab-chats"))).rejects.toThrow();
  });
});

describe("chat-sync, R12: whole chats", () => {
  it("test_r12_no_file_is_replaced_and_nothing_goes_unsaid", async () => {
    const dir = await withChats([{ id: "a", title: "Bread rye", says: ["you: One."] }, { id: "b", title: "Bread? rye", says: ["you: Two."] }, { id: "c", title: "BREAD RYE", says: ["you: Three."] }]);
    const desk = await madeUpDesktop(dir);
    for (const n of ["1", "2", "3"]) await press("chats", dir, [`:${n}`, "y"], { env: desk.env });
    const folder = join(dir, "Downloads/hermitcrab-chats");
    const names = await readdir(folder);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(3);
    expect((await Promise.all(names.map((name) => readFile(join(folder, name), "utf8")))).join("")).toMatch(/One[\s\S]*Two[\s\S]*Three|Two|Three/);
    const many = await withChats(Array.from({ length: 25 }, (_, i): Talk => ({ id: `m${i}`, title: `Bread ${i}`, says: ["you: x"] })));
    expect((await press("chats bread", many, ["y"], { env: desk.env })).said).toMatch(/5 .*left/);
    const alone = await press("chats --yes", many, [], { env: none, interactive: false });
    expect(alone.code).toBe(2);
    expect(await readdir(join(many, "Downloads/hermitcrab-chats"))).toHaveLength(20);
  });

  it("test_r12_a_chat_without_its_start_is_told", async () => {
    const dir = await home();
    const chat = talk({ id: "a", title: "Cut", says: ["you: One.", "you: Two."] });
    (chat.mapping as Record<string, { parent: string }>).m0!.parent = "gone";
    await fill(dir, { "e.json": JSON.stringify([chat]) });
    expect((await press(`chats cut --file ${dir}/out --export ${dir}/e.json`, dir, [], { env: none })).said).toMatch(/without (?:its|their) start/);
  });

  it("test_r12_odd_titles_make_usable_names", async () => {
    const chat = (title: string) => readChatGPTExport(JSON.stringify([talk({ id: "a", title, says: ["you: x"] })])).chats[0]!;
    for (const title of ["../../etc/passwd", "a/b\\c", "\ud835".repeat(40), "𝗕".repeat(80), "...", "con", "x\u202ey"]) {
      const { name } = await chatAsFile(chat(title));
      expect(name).not.toMatch(/[/\\]|\.\.|\u202e/);
      expect(name.isWellFormed()).toBe(true);
    }
  });
});
