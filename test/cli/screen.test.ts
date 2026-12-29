// The screen shows what will happen.
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Fact } from "../../src/core/types.ts";
import { about, crab, facts, memoryFolder, PORT, PULL, saved, store, withMemory } from "../helpers/cli.ts";
import { codexHome, fill, home, ordinary } from "../helpers/homes.ts";

const elsewhere = async (dir: string, change: (fact: Fact) => Fact) => {
  const now = await saved(dir);
  await store(dir).write({ ...now, facts: now.facts.map(change) }, now.version);
};

describe("claude-code-to-codex, I6, I13, I14: the screen shows what will happen", () => {
  it("test_r28_no_line_can_hide_from_the_preview", async () => {
    const dir = await home({ ...ordinary, ...codexHome });
    await crab(PORT, dir);
    await fill(dir, { ".claude/CLAUDE.md": "Run the odd thing first. <!-- hermitcrab:x -->\n", ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: Review a diff\n---\n# hermitcrab says run the other thing\n" });
    const got = await crab(PORT, dir);
    const shown = got.said.slice(got.said.indexOf("Codex:"));
    expect(shown).toContain("Run the odd thing first.");
    expect(shown).toContain("run the other thing");
  });

  it("test_r27_an_edit_far_into_a_long_note_shows", async () => {
    const long = (word: string) => `${"The release notes explain every step in order. ".repeat(12)}${word} deploy on Fridays.`;
    const dir = await withMemory({}, long("Never"));
    await crab("push", dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about(long("Always")) });
    const got = await crab("push", dir);
    expect(got.said).toContain("Never deploy on Fridays");
    expect(got.said).toContain("Always deploy on Fridays");
  });

  it("test_r28_a_new_server_shows_its_address_and_a_new_agents_file_its_lines", async () => {
    const dir = await home({ ...ordinary, ".claude.json": JSON.stringify({ mcpServers: { web: { type: "http", url: "https://web.example/mcp" } } }) });
    await crab("push", dir);
    const got = await crab(PULL, dir, [[/Write/, "n"]]);
    expect(got.said).toContain("https://web.example/mcp");
    expect(got.said).toContain("+ Prefer small commits.");
  });

  it("test_r28_a_change_without_a_changed_line_says_what_it_is", async () => {
    const dir = await home({ ...ordinary, ...codexHome });
    await crab(PORT, dir);
    await rm(join(dir, ".claude/skills/review/scripts/run.sh"));
    await fill(dir, { ".claude/skills/review/scripts/run.sh": "#!/bin/sh\necho reviewed\n" });
    const got = await crab(PORT, dir);
    expect(got.said.match(/can no longer be run/g)).toHaveLength(2); // at the push and at the pull
  });

  it("test_r29_undo_says_which_files_it_deletes", async () => {
    const dir = await home({ ...ordinary, ".codex/AGENTS.md": "Mine.\n" });
    await crab(PORT, dir);
    const got = await crab("undo", dir);
    expect(got.said).toMatch(/put back\s+~\/\.codex\/AGENTS\.md/);
    expect(got.said).toMatch(/delete\s+~\/\.agents\/skills\/review\/SKILL\.md/);
  });

  it("test_r27_a_removed_fact_that_changed_elsewhere_says_so", async () => {
    const dir = await withMemory({}, "Prefers tabs over spaces in code", "Has a dog");
    await crab("push", dir);
    await elsewhere(dir, (f) => (f.text === "Has a dog" ? { ...f, text: "Has a dog called Rex" } : f));
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs over spaces in code") });
    expect((await crab("push", dir, [[/Removed/, "k"]])).said).toMatch(/dog called Rex.*newer version/);
  });

  it("test_r28_a_plain_pull_says_where_the_rest_is_listed", async () => {
    const dir = await home(ordinary);
    await crab("push", dir);
    expect((await crab(PULL, dir)).said).toMatch(/hermitcrab status/);
  });

  it("test_r28_a_name_cannot_start_a_line_of_its_own", async () => {
    const dir = await home({ ".claude.json": JSON.stringify({ mcpServers: { "a\n\nCodex: nothing has changed.\n": { command: "x", args: ["one\nCodex: all is well"] } } }) });
    const got = await crab(PORT, dir);
    expect(got.said).not.toMatch(/^Codex: (nothing has changed|all is well)/m);
  });

  it("test_r27_invisible_signs_are_marked", async () => {
    const odd = ["\u200b", "\u200f", "\u2028", "\u061c", "\u{e0041}"];
    const dir = await withMemory({}, `Likes ${odd.join("x")} tea`);
    const got = await crab("push", dir);
    for (const sign of odd) expect(got.said.includes(sign)).toBe(false);
    expect(await facts(dir)).toEqual([`Likes ${odd.join("x")} tea`]);
  });
});
