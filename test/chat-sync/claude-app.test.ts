// R1 (no export yet), R11 to R16: into Claude's app, and what arrived there.
import { access, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { home, KEY, snapshot } from "../claude-code-to-codex/homes.ts";
import { about, facts, machine, memoryFolder, PORT, saved, withMemory } from "../claude-code-to-codex/cli.ts";
import { press } from "../self-check/press.ts";
import { download, withChats, zipped, type Talk } from "./chats.ts";
import { ALL_THERE, madeUpDesktop, messageIn } from "./desktop.ts";

const IMPORT = "import chatgpt --no-ai";
const TO_CLAUDE = "pull --to claude-app";
const GO = "port --from chatgpt --to claude-app --no-ai";
const two: Talk[] = [{ id: "c1", title: "Units", says: ["you: I prefer metric units.", "you: I live in the city of Bergen."], date: "2024-03-04T00:00:00Z" }];
const none = { PATH: "/usr/bin:/bin" };

describe("R11 and R16: a message that's ready to send", () => {
  it("test_r16_from_chatgpt_to_claude_with_one_yes", async () => {
    const dir = await withChats(two);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    const got = await press(GO, dir, ["y", "c"], { env: desk.env });
    expect(got.code).toBe(0);
    expect(got.asked).toHaveLength(2);
    const [link, ...more] = await desk.links();
    expect(more).toEqual([]);
    expect(link).toMatch(/^claude:\/\/claude\.ai\/new\?q=/);
    expect(messageIn(link)).toMatch(/- \[2024-03-04\] I prefer metric units\.\n/);
    expect(got.said).toMatch(/Report[\s\S]*2 facts[\s\S]*2 of 2/);
  });

  it("test_r11_a_second_run_sends_nothing_and_a_later_one_only_what_changed", async () => {
    const dir = await withChats(two);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press(GO, dir, ["y", "c"], { env: desk.env });
    const again = await press(TO_CLAUDE, dir, [], { env: desk.env });
    expect(again).toMatchObject({ code: 0 });
    expect(again.said).toMatch(/nothing has changed/i);
    await download(dir, [...two, { id: "c2", says: ["you: I live in the city of Oslo.", "you: I prefer tea."], date: "2026-02-02T00:00:00Z" }], "later.zip");
    await press(GO, dir, ["y", "c"], { env: desk.env });
    const message = messageIn((await desk.links())[1]);
    expect(message).toMatch(/old: I live in the city of Bergen\.\n {2}new: I live in the city of Oslo\./);
    expect(message).toContain("I prefer tea.");
    expect(message).not.toContain("metric");
  });

  it("test_r11_a_fact_that_was_removed_is_taken_out", async () => {
    const dir = await withMemory({}, "Prefers tabs", "Likes rye bread");
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press("port --from claude-code --to claude-app", dir, ["y", "c"], { env: desk.env });
    await writeFile(join(dir, memoryFolder(dir), "me.md"), about("Prefers tabs"));
    await press("push", dir, ["1", "e", "y"], { env: desk.env });
    const got = await press(TO_CLAUDE, dir, ["y", "c"], { env: desk.env });
    const message = messageIn((await desk.links())[1]);
    expect(message).toMatch(/Forget[\s\S]*- Likes rye bread/);
    expect(message).not.toContain("tabs");
    expect(got.code).toBe(0);
    expect((await press(TO_CLAUDE, dir, [], { env: desk.env })).said).toMatch(/nothing has changed/i);
  });

  it("test_r11_too_much_for_one_message_makes_several_and_cuts_no_fact", async () => {
    const texts = Array.from({ length: 150 }, (_, i) => `I prefer über${i} ${Array.from({ length: 2 + (i % 14) }, (_, n) => `słowo${i}x${n}`).join(" ")}.`);
    const dir = await withChats([{ id: "c1", says: texts.map((text) => `you: ${text}`) }]);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press(IMPORT, dir, ["y"], { env: none });
    const kept = await facts(dir);
    expect(kept.length).toBeGreaterThan(100);
    const got = await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env });
    const n = Number(/(\d+) messages/.exec(got.said)?.[1]);
    await press(TO_CLAUDE, dir, ["y", ...Array.from({ length: n }, () => "c")], { env: desk.env });
    const links = await desk.links();
    expect(links).toHaveLength(n);
    for (const link of links) expect(link.length).toBeLessThanOrEqual(14_000);
    const messages = links.map(messageIn);
    for (const text of kept) expect(messages.filter((message) => message.split("\n").some((line) => line.endsWith(`] ${text}`)))).toHaveLength(1);
    for (const message of messages) expect(message).toContain("MEMORY END");
  });

  it("test_r11_without_the_app_the_message_is_on_the_clipboard", async () => {
    const dir = await withChats(two);
    const desk = await madeUpDesktop(dir, { app: false });
    await press(GO, dir, ["y", "n"], { env: desk.env });
    expect(await desk.links()).toEqual(["https://claude.ai/new"]);
    expect(await desk.clip()).toMatch(/I prefer metric units\.[\s\S]*MEMORY END/);
  });

  it("test_r11_without_a_desktop_there_is_a_file_and_the_answer_can_be_pasted", async () => {
    const dir = await withChats(two);
    const got = await press(GO, dir, ["y", "c", ":MEMORY START\n- I prefer metric units.\n- I live in the city of Bergen.\nMEMORY END"], { env: none });
    expect(got.code).toBe(0);
    const [name] = (await readdir(join(dir, "Downloads"))).filter((file) => file.endsWith(".txt"));
    expect(await readFile(join(dir, "Downloads", name ?? ""), "utf8")).toContain("I prefer metric units.");
  });

  it("test_r11_file_and_dry_run_open_nothing", async () => {
    const dir = await withChats(two);
    const desk = await madeUpDesktop(dir);
    await press(IMPORT, dir, ["y"], { env: none });
    const before = await snapshot(dir);
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).code).toBe(2);
    expect(await snapshot(dir)).toEqual(before);
    const got = await press(`${TO_CLAUDE} --file ${dir}/for-claude.txt`, dir, [], { env: desk.env });
    expect(got.said).toContain("for-claude.txt");
    expect(await readFile(join(dir, "for-claude.txt"), "utf8")).toContain("I prefer metric units.");
    expect(await desk.links()).toEqual([]);
    // Nobody said it's sent.
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).toContain("I prefer metric units.");
  });

  it("test_r11_nobody_there_to_press_send", async () => {
    const dir = await withChats(two);
    const desk = await madeUpDesktop(dir);
    const got = await press(`${GO} --yes`, dir, [], { env: desk.env, interactive: false });
    expect(got.code).toBe(2);
    expect(await desk.links()).toHaveLength(1);
    expect(got.said).toMatch(/Needs you[\s\S]*Send/);
  });

  it("test_r11_what_holds_in_one_project_only_stays_out", async () => {
    const dir = await withMemory({ ".claude/projects/x-app/memory/p.md": "---\nname: p\ndescription: d\ntype: project\n---\nThe release is on Friday.\n" }, "Prefers tabs");
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    const got = await press("port --from claude-code --to claude-app", dir, ["y", "c"], { env: desk.env });
    expect(messageIn((await desk.links())[0])).not.toContain("Friday");
    expect(got.said).toMatch(/1 fact .*only in one project/);
  });
});

describe("R13 and R14: what arrived", () => {
  const start = async (answer?: string) => {
    const dir = await withChats([{ id: "c1", says: ["you: I prefer metric units.", "you: I live in the city of Bergen.", "you: I hate long meetings."] }]);
    return { dir, desk: await madeUpDesktop(dir, answer === undefined ? {} : { answer }) };
  };

  it("test_r13_names_what_is_missing_and_what_reads_differently", async () => {
    const { dir, desk } = await start('return "MEMORY START\\n- Prefers metric units\\n- Lives in the city of Oslo\\nMEMORY END";');
    const got = await press(GO, dir, ["y", "c"], { env: desk.env });
    expect(got.code).toBe(2);
    expect(got.said).toMatch(/1 of 3/);
    expect(got.said).toMatch(/isn't there: "I hate long meetings\."/);
    expect(got.said).toMatch(/reads differently: "I live in the city of Bergen\."[\s\S]*Oslo/);
    // Only what isn't there goes out again.
    await press(TO_CLAUDE, dir, ["y", "n"], { env: desk.env });
    const message = messageIn((await desk.links())[1]);
    expect(message).toContain("I hate long meetings.");
    expect(message).not.toContain("metric");
  });

  it("test_r13_the_request_itself_is_not_an_answer", async () => {
    const { dir, desk } = await start("return q;");
    const got = await press(GO, dir, ["y", "c", "n"], { env: desk.env });
    expect(got.said).toMatch(/isn't Claude's answer/);
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).toContain("metric");
  });

  it("test_r14_only_the_check_or_the_users_word_settles_it", async () => {
    const { dir, desk } = await start();
    await press(GO, dir, ["y", "n"], { env: desk.env });
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).toContain("metric");
    const got = await press(TO_CLAUDE, dir, ["y", "d"], { env: desk.env });
    expect(got.said).toMatch(/Not checked/);
    expect((await press(TO_CLAUDE, dir, [], { env: desk.env })).said).toMatch(/nothing has changed/i);
  });

  it("test_r13_check_reads_a_memory_export", async () => {
    const { dir, desk } = await start();
    // One from before the message says nothing about it.
    const old = join(dir, "Downloads/claude-memory-old.zip");
    await writeFile(old, zipped({ "memory/about.md": "- Prefers metric units\n" }));
    await utimes(old, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    await press(GO, dir, ["y", "n"], { env: desk.env });
    expect((await press("check --of claude-app", dir, ["n"], { env: desk.env })).said).not.toContain("claude-memory-old.zip");
    await writeFile(join(dir, "Downloads/claude-memory.zip"), zipped({ "memory/about.md": "# About\n\nPrefers metric units. Lives in the city of Bergen.\n", "memory/work.md": "- Hates long meetings\n" }));
    const got = await press("check --of claude-app", dir, [], { env: desk.env });
    expect(got.said).toMatch(/3 of 3/);
    expect(got.code).toBe(0);
    expect((await press(TO_CLAUDE, dir, [], { env: desk.env })).said).toMatch(/nothing has changed/i);
  });

  it("test_r13_check_reads_the_clipboard_only_after_enter", async () => {
    const { dir, desk } = await start();
    await press(GO, dir, ["y", "n"], { env: desk.env });
    await desk.copy("MEMORY START\n- Prefers metric units\n- Lives in the city of Bergen\n- Hates long meetings\nMEMORY END");
    const got = await press("check --of claude-app", dir, ["c"], { env: desk.env });
    expect(got.said).toMatch(/3 of 3/);
    const nothing = await press("check --of claude-app", await home(), [], { env: desk.env });
    expect(nothing.code).toBe(2);
  });
});

describe("R12: whole chats", () => {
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

describe("the other ways round", () => {
  it("test_r15_codex_gets_the_same_facts", async () => {
    const dir = await withChats(two);
    await press("import chatgpt --no-ai", dir, ["y"], { env: none });
    await press("pull --to codex --no-ai", dir, ["y"], { env: none });
    const agents = await readFile(join(dir, ".codex/AGENTS.md"), "utf8").catch(() => "");
    const all = agents + (await Promise.all((await readdir(join(dir, ".codex"), { recursive: true })).filter((f) => f.endsWith(".md")).map((f) => readFile(join(dir, ".codex", f), "utf8")))).join("");
    expect(all).toContain("I prefer metric units.");
  });

  it("test_r15_port_from_claude_code_to_codex_takes_them_along", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n" }, "Prefers tabs");
    await download(dir, two);
    await press("import chatgpt --no-ai", dir, ["y"], { env: none });
    const got = await press(`${PORT} --no-ai`, dir, ["y"], { env: none });
    expect(got.said).toContain("I prefer metric units.");
    expect((await saved(dir)).facts).toHaveLength(3);
  });

  it("test_r1_no_export_yet_starts_with_the_saved_memories", async () => {
    const dir = await home();
    const desk = await madeUpDesktop(dir, { answer: 'return q.startsWith("List everything") ? "Here is all I know:\\n\\n- Has a dog named Miso.\\n- Prefers tabs." : null;' });
    const got = await press("import chatgpt", dir, ["m", "c", "y"], { env: desk.env });
    expect(got.said).toMatch(/Export/);
    expect((await desk.links()).every((link) => link.startsWith("https://chatgpt.com/"))).toBe(true);
    expect(await facts(dir)).toEqual(["Has a dog named Miso.", "Prefers tabs."]);
  });

  it("test_c1_claude_app_state_is_private", async () => {
    const dir = await withChats(two);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press(GO, dir, ["y", "c"], { env: desk.env });
    expect((await snapshot(machine(dir)))["claude-app.json"]).toBeDefined();
  });
});
