// What's in Claude after a message.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { whatArrived } from "../../src/connectors/claude-app/arrived.ts";
import { download, type Talk, withChats, zipped } from "../helpers/chats.ts";
import { about, facts, memoryFolder, withMemory } from "../helpers/cli.ts";
import { ALL_THERE, madeUpDesktop } from "../helpers/desktop.ts";
import { fill } from "../helpers/homes.ts";
import { press } from "../helpers/press.ts";

const NO_AI = "import chatgpt --no-ai";
const GO = "port --from chatgpt --to claude-app --no-ai";
const TO_CLAUDE = "pull --to claude-app";
const none = { PATH: "/usr/bin:/bin" };
const says = (...lines: string[]): Talk[] => [{ id: "c1", title: "Talk", says: lines.map((line) => `you: ${line}`) }];

describe("chat-sync, R11 to R14: what's in Claude", () => {
  const TWO = says("I prefer metric units.", "I live in the city of Bergen.");
  const CHANGED = [...TWO, { id: "c2", says: ["you: I live in the city of Oslo."], date: "2026-06-01T00:00:00Z" }];

  it("test_r14_check_settles_only_what_was_sent", async () => {
    const texts = Array.from({ length: 150 }, (_, i) => `I prefer über${i} ${Array.from({ length: 2 + (i % 14) }, (_, n) => `słowo${i}x${n}`).join(" ")}.`);
    const dir = await withChats([{ id: "c1", says: texts.map((text) => `you: ${text}`) }]);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press(NO_AI, dir, ["y"], { env: none });
    await press(TO_CLAUDE, dir, ["y", "c", "n"], { env: desk.env });
    const got = await press("check --of claude-app", dir, ["d"], { env: desk.env });
    expect(got.said).toMatch(/Not sent yet/);
    expect(got.said).not.toMatch(/Claude's own answer|isn't there/);
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).not.toMatch(/nothing has changed/);
  });

  it("test_r13_a_replacement_that_claude_ignored_is_not_done", async () => {
    const dir = await withChats(TWO);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press(GO, dir, ["y", "c"], { env: desk.env });
    await download(dir, CHANGED, "later.zip");
    const ignores = await madeUpDesktop(dir, { answer: 'return "MEMORY START\\nI live in the city of Bergen.\\nMEMORY END";' }).catch(async () => desk);
    const got = await press(GO, dir, ["y", "c"], { env: ignores.env });
    expect(got.said).toMatch(/still .*Bergen/);
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).toMatch(/Oslo/);
  });

  it("test_r13_counts_what_is_there_and_what_is_gone_apart", () => {
    const got = whatArrived([{ gone: ["a"], old: "Likes rye bread" }, { gone: ["b"], add: { id: "b", text: "Lives in the city of Oslo", date: "" }, old: "Lives in the city of Bergen" }], "- The user likes rye bread a lot\n- Lives in the city of Oslo\n- Lives in the city of Bergen", []);
    expect(got.there.map((t) => t.add?.text)).toEqual(["Lives in the city of Oslo"]); // the other one isn't gone
    expect(got.lingering.map((l) => l.old)).toEqual(["Likes rye bread", "Lives in the city of Bergen"]);
  });

  it("test_r11_remember_and_forget_never_name_the_same_line", async () => {
    const dir = await withMemory({}, "Prefers tabs");
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press("port --from claude-code --to claude-app", dir, ["y", "c"], { env: desk.env });
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Has a red kite at home") });
    await press("push", dir, ["c", "a", "y"], { env: desk.env });
    await download(dir, says("I prefer tabs."));
    await press(NO_AI, dir, ["y"], { env: none });
    expect(await facts(dir)).toContain("I prefer tabs.");
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).not.toMatch(/remove/);
  });

  it("test_r11_a_file_made_by_hand_can_be_checked_and_replaces_nothing", async () => {
    const dir = await withChats(TWO);
    const desk = await madeUpDesktop(dir);
    await press(NO_AI, dir, ["y"], { env: none });
    await fill(dir, { "notes.md": "mine" });
    await press(`${TO_CLAUDE} --file ${dir}/notes.md`, dir, [], { env: desk.env });
    expect(await readFile(join(dir, "notes.md"), "utf8")).toBe("mine");
    await press(`${TO_CLAUDE} --file ${dir}/new.md`, dir, [], { env: desk.env });
    await desk.copy("MEMORY START\nI prefer metric units.\nI live in the city of Bergen.\nMEMORY END");
    expect((await press("check --of claude-app", dir, ["c"], { env: desk.env })).said).toMatch(/2 of 2/);
  });

  it("test_r16_facts_that_were_not_on_the_list_are_shown_before_they_go", async () => {
    const dir = await withMemory({}, "Has an old secret");
    await press("push", dir, ["y"], { env: none });
    await download(dir, says("I prefer tea."));
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    const got = await press(GO, dir, ["y", "n"], { env: desk.env });
    expect(got.said).toMatch(/new .*Has an old secret/);
    expect(await desk.links()).toEqual([]);
    await download(dir, says("I prefer tea.", "I prefer rain."));
    expect((await press("port --from chatgpt --to claude-app --no-ai --dry-run", dir, [], { env: desk.env })).code).toBe(2);
  });

  it("test_r11_half_an_emoji_breaks_nothing", async () => {
    const dir = await withChats(says("I love pizza \ud83c a lot."));
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    expect((await press(GO, dir, ["y", "c"], { env: desk.env })).code).toBe(0);
  });

  it("test_r13_a_missing_fact_in_an_export_is_sent_again", async () => {
    const dir = await withChats(TWO);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press(GO, dir, ["y", "c"], { env: desk.env });
    await writeFile(join(dir, "Downloads/claude-memory.zip"), zipped({ "memory/a.md": "- I prefer metric units.\n" }));
    const got = await press("check --of claude-app", dir, [], { env: desk.env });
    expect(got.said).toMatch(/isn't there: "I live/);
    expect(got.said).not.toMatch(/Claude's own answer/);
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).toMatch(/Bergen/);
  });
});
