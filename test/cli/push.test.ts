import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Fact } from "../../src/core/types.ts";
import { about, crab, facts, machine, memoryFolder, saved, store, withMemory, YES, type Answers } from "../helpers/cli.ts";
import { fill, home, ordinary, snapshot, text } from "../helpers/homes.ts";

const bytes = (t: string) => new TextEncoder().encode(t);
const count = (asked: string[], pattern: RegExp) => asked.filter((q) => pattern.test(q)).length;

describe("claude-code-to-codex, R27: push", () => {
  it("test_r27_shows_groups_and_saves_what_is_accepted", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs", "Works on compilers");
    const got = await crab("push --from claude-code", dir);
    expect(got.code).toBe(0);
    for (const item of ["skill review", "rule git", "command fix", "subagent tester", "CLAUDE.md", "servers", "Prefers tabs", "Works on compilers"]) expect(got.said).toContain(item);
    expect(got.asked).toHaveLength(2); // one for the setup, one for the memory
    const contents = await saved(dir);
    expect([...contents.setup.keys()]).toEqual(["commands/fix.md", "mcp.jsonc", "rules/CLAUDE.md", "rules/git.md", "skills/review/SKILL.md", "skills/review/scripts/run.sh", "subagents/tester.md"]);
    expect(await facts(dir)).toEqual(["Prefers tabs", "Works on compilers"]);
    for (const fact of contents.facts) expect(fact).toMatchObject({ home: "personal", scope: "all", approved: "2026-12-22" });
  });

  it("test_r27_without_from_it_takes_claude_code", async () => {
    const dir = await home(ordinary);
    expect((await crab("push", dir)).code).toBe(0);
    expect((await saved(dir)).setup.size).toBe(7);
  });

  it("test_r27_a_skipped_group_is_not_saved_and_shows_again", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs");
    const skip: Answers = [[/setup.*save all/, "a"], [/memory.*save all/, "s"]];
    await crab("push", dir, skip);
    expect(await facts(dir)).toEqual([]);
    expect((await saved(dir)).setup.size).toBe(7);
    const again = await crab("push", dir);
    expect(again.asked).toHaveLength(1);
    expect(await facts(dir)).toEqual(["Prefers tabs"]);
  });

  it("test_r27_choosing_one_by_one", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "Rule a.\n", ".claude/rules/b.md": "Rule b.\n" }, "Prefers tabs", "Works on compilers", "Lives by the sea");
    const pick: Answers = [[/save all/, "c"], [/rule a/, "y"], [/rule b/, "s"], [/tabs/, "y"], [/compilers/, "s"], [/sea/, "r"]];
    expect((await crab("push", dir, pick)).code).toBe(0);
    expect([...(await saved(dir)).setup.keys()]).toEqual(["rules/a.md"]);
    expect(await facts(dir)).toEqual(["Prefers tabs"]);
    expect(await facts(dir, "rejected")).toEqual(["Lives by the sea"]);
    const again = await crab("push", dir);
    expect(again.said).toContain("rule b");
    expect(again.said).toContain("Works on compilers");
    expect(again.said).not.toMatch(/rule a\b|tabs|by the sea/);
    expect(await facts(dir)).toEqual(["Prefers tabs", "Works on compilers"]);
  });

  it("test_r27_a_skill_is_one_item_with_all_its_files", async () => {
    const dir = await home(ordinary);
    const got = await crab("push", dir, [[/save all/, "c"], [/skill review/, "y"], [/./, "s"]]);
    expect(count(got.asked, /skill review/)).toBe(1);
    expect([...(await saved(dir)).setup.keys()]).toEqual(["skills/review/SKILL.md", "skills/review/scripts/run.sh"]);
  });

  it("test_r27_an_edited_file_and_an_edited_fact_show_what_changed", async () => {
    const dir = await withMemory({ ".claude/rules/git.md": "Prefer small commits.\nNever force a push.\n" }, "Prefers tabs over spaces in code", "Works on compilers");
    await crab("push", dir);
    const [before] = (await saved(dir)).facts.filter((f) => f.text.includes("tabs"));
    await fill(dir, { ".claude/rules/git.md": "Prefer tiny commits.\nNever force a push.\n", [`${memoryFolder(dir)}/me.md`]: about("Prefers two spaces over tabs in code", "Works on compilers") });
    const got = await crab("push", dir, YES, { now: "2027-01-10T10:00:00Z" });
    expect(got.said).toContain("- Prefer small commits.");
    expect(got.said).toContain("+ Prefer tiny commits.");
    expect(got.said).toContain("Prefers tabs over spaces in code");
    expect(got.said).toContain("Prefers two spaces over tabs in code");
    expect(got.said).not.toContain("compilers");
    expect(got.asked).toHaveLength(2);
    const after = (await saved(dir)).facts.find((f) => f.id === before?.id);
    expect(after).toMatchObject({ text: "Prefers two spaces over tabs in code", updated: "2027-01-10" });
    expect(await facts(dir)).toHaveLength(2);
  });

  it("test_r27_close_facts_are_asked_one_by_one", async () => {
    const first = "Prefers short answers with an example at the end";
    const close = "Prefers short answers with one example at the end";
    for (const [key, active, rejected] of [["b", [first, close], []], ["n", [close], []], ["o", [first], [close]], ["s", [first], []]] as const) {
      const dir = await withMemory({}, first);
      await crab("push", dir);
      await fill(dir, { [`${memoryFolder(dir)}/more.md`]: about(close, "Has a dog", "Has a cat") });
      const got = await crab("push", dir, [[/What should stay/, key], [/save all/, "a"]]);
      expect(count(got.asked, /What should stay/)).toBe(1);
      expect((await facts(dir)).filter((t) => t.startsWith("Prefers"))).toEqual([...active].sort());
      expect(await facts(dir, "rejected")).toEqual(rejected);
      const again = await crab("push", dir, [[/What should stay/, "s"]]);
      expect(again.asked).toHaveLength(key === "s" ? 1 : 0);
    }
  });

  it("test_r27_removed_here_stays_in_the_store_and_is_asked_once", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "Rule a.\n", ".claude/rules/b.md": "Rule b.\n" }, "Prefers tabs", "Has a dog");
    await crab("push", dir);
    await rm(join(dir, ".claude/rules/b.md"));
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs") });
    const got = await crab("push", dir, [[/Removed on this computer/, "k"]]);
    expect(got.said).toContain("rule b");
    expect(got.said).toContain("Has a dog");
    expect((await saved(dir)).setup.has("rules/b.md")).toBe(true);
    expect(await facts(dir)).toEqual(["Has a dog", "Prefers tabs"]);
    expect((await crab("push", dir, [])).asked).toEqual([]);
  });

  it("test_r27_removed_everywhere_when_the_user_says_so", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "Rule a.\n", ".claude/rules/b.md": "Rule b.\n", ".claude/rules/c.md": "Rule c.\n" }, "Prefers tabs", "Has a dog");
    await crab("push", dir);
    await rm(join(dir, ".claude/rules/b.md"));
    await rm(join(dir, ".claude/rules/c.md"));
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs") });
    await crab("push", dir, [[/Removed on this computer/, "c"], [/rule b/, "e"], [/rule c/, "k"], [/dog/, "e"]]);
    expect([...(await saved(dir)).setup.keys()]).toEqual(["rules/a.md", "rules/c.md"]);
    expect(await facts(dir)).toEqual(["Prefers tabs"]);
    expect((await crab("push", dir, [])).asked).toEqual([]);
  });

  it("test_r27_a_computer_that_never_saw_a_fact_does_not_call_it_removed", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "Rule a.\n" }, "Prefers tabs", "Has a dog");
    await crab("push", dir);
    // The same store on a new computer: nothing is remembered there, and its files say something else.
    await rm(join(machine(dir), "state.json"));
    await rm(join(machine(dir), "base"), { recursive: true });
    await rm(join(dir, ".claude/rules/a.md"));
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs") });
    const got = await crab("push", dir, []);
    expect(got).toMatchObject({ code: 0, asked: [] });
    expect((await saved(dir)).setup.has("rules/a.md")).toBe(true);
  });

  it("test_r27_two_versions_of_a_file_are_asked_about", async () => {
    for (const [key, result, left] of [["h", "Here.\n", 0], ["t", "Rule a.\n", 0], ["s", "Rule a.\n", 1]] as const) {
      const dir = await home({ ".claude/rules/a.md": "Rule a.\n", ".claude/rules/n.md": "N.\n" });
      await crab("push", dir);
      await rm(join(machine(dir), "state.json"));
      await fill(dir, { ".claude/rules/a.md": "Here.\n" });
      const got = await crab("push", dir, [[/rule a.*Which one stays/s, key]]);
      expect(got.said).toMatch(/Here\./);
      expect(text((await saved(dir)).setup.get("rules/a.md")?.bytes)).toContain(result);
      expect((await crab("push", dir, [[/Which one stays/, "s"]])).asked).toHaveLength(left);
    }
  });

  it("test_r27_what_two_computers_saved_at_once_is_settled_by_the_user", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "Rule a.\n" }, "Prefers tabs");
    await crab("push", dir);
    const base = await saved(dir);
    const version = (t: string) => ({ ...base, setup: new Map([["rules/a.md", { bytes: bytes(`${t}\n`), executable: false }]]), facts: base.facts.map((f): Fact => ({ ...f, text: t })) });
    await store(dir).write(version("From one"), base.version);
    await store(dir).write(version("From two"), base.version);
    const pull = await crab("pull --to codex", dir, []);
    expect(pull.code).toBe(2);
    expect(pull.said).toMatch(/push/);
    const got = await crab("push", dir, [[/rule a.*Two computers/s, "1"], [/Two computers/, "2"], [/save all/, "s"], [/Which one stays|What should stay/, "s"], [/Removed/, "s"]]);
    expect(count(got.asked, /Two computers/)).toBe(2);
    const after = await saved(dir);
    expect(after.clashes).toEqual([]);
    expect(after.factClashes ?? []).toEqual([]);
    expect(text(after.setup.get("rules/a.md")?.bytes)).toMatch(/^From (one|two)\n$/);
    expect(after.facts).toHaveLength(1);
  });

  it("test_r27_two_edits_of_one_file_are_combined_and_shown", async () => {
    const lines = (a: string, z: string) => `${a}\nTwo.\nThree.\nFour.\nFive.\nSix.\n${z}\n`;
    const dir = await home({ ".claude/skills/s/notes.md": lines("One.", "Seven."), ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: S\n---\nS.\n" });
    await crab("push", dir);
    const base = await saved(dir);
    await store(dir).write({ ...base, setup: new Map([...base.setup, ["skills/s/notes.md", { bytes: bytes(lines("One.", "Seven, elsewhere.")), executable: false }]]) }, base.version);
    await fill(dir, { ".claude/skills/s/notes.md": lines("One, here.", "Seven.") });
    const got = await crab("push", dir);
    expect(got.said).toMatch(/combined/i);
    expect(text((await saved(dir)).setup.get("skills/s/notes.md")?.bytes)).toBe(lines("One, here.", "Seven, elsewhere."));
    expect((await crab("push", dir, [])).asked).toEqual([]);
  });

  it("test_r27_no_setup_at_all", async () => {
    const dir = await home();
    const got = await crab("push", dir, []);
    expect(got.code).toBe(1);
    expect(got.said).toMatch(/Claude Code/);
    expect(await snapshot(dir)).toEqual({});
  });

  it("test_r27_what_is_left_out_is_listed_with_a_reason", async () => {
    const dir = await home({ ".claude/rules/a.md": "Rule a.\n", ".claude/settings.json": '{"hooks":{"Stop":[{"hooks":[]}]}}' });
    const got = await crab("push", dir);
    expect(got.said).toMatch(/hooks.*run commands by themselves/);
  });

  it("test_r27_text_cannot_steer_the_terminal", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "Rule \u001b[2Ja.\n" }, "Likes \u001b[8mhidden\u001b[0m text\u0007");
    const got = await crab("push", dir, [[/save all/, "c"], [/rule a/, "y"], [/Likes/, "y"]]);
    expect(got.said).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/);
    expect(await facts(dir)).toEqual(["Likes \u001b[8mhidden\u001b[0m text\u0007"]); // saved as the user wrote it
  });
});
