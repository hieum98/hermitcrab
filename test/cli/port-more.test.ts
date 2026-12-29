// More about port and status.
import { rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { about, type Answers, crab, memoryFolder, PORT, saved, withMemory } from "../helpers/cli.ts";
import { codexHome, fill, home, ordinary, snapshot } from "../helpers/homes.ts";

const memory = (dir: string, files: Record<string, string>) => fill(dir, Object.fromEntries(Object.entries(files).map(([name, text]) => [`${memoryFolder(dir)}/${name}`, text])));
const projectNote = (...bullets: string[]) => about(...bullets).replace("type: user", "type: project");

describe("claude-code-to-codex, I12 and I16", () => {
  it("test_r29_status_with_memory_only_shows_codex_too", async () => {
    const dir = await withMemory({}, "Prefers tabs");
    await crab("push", dir);
    expect((await crab("status", dir, [])).said).toContain("~/.codex/AGENTS.md");
  });

  it("test_d7_where_a_fact_counts_can_be_changed_while_approving", async () => {
    const dir = await withMemory({}, "Prefers tabs");
    await memory(dir, { "p.md": projectNote("Uses pnpm") });
    await crab("push", dir, [[/save all/, "c"], [/./, "w"]]);
    const scopes = Object.fromEntries((await saved(dir)).facts.map((f) => [f.text, f.scope]));
    expect(scopes).toEqual({ "Prefers tabs": "project:app", "Uses pnpm": "all" });
    expect((await crab("push", dir, [])).asked).toEqual([]);
    await memory(dir, { "me.md": about("Prefers tabs always") });
    await crab("push", dir);
    expect((await saved(dir)).facts.find((f) => f.text === "Prefers tabs always")?.scope).toBe("project:app");
  });

  it("test_r27_memory_moved_to_another_folder_is_not_removed", async () => {
    const dir = await withMemory({}, "Prefers tabs");
    await crab("push", dir);
    await rm(join(dir, ".claude/projects"), { recursive: true });
    await fill(dir, { ".claude/settings.json": '{"autoMemoryDirectory":"~/notes"}' });
    expect((await crab("push", dir, [])).asked).toEqual([]);
  });

  it("test_r27_a_name_in_brackets_is_not_a_newer_version", async () => {
    const dir = await home({ ".claude/rules/a.md": "A.\n", ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: S\n---\nS.\n", ".claude/skills/s/notes (old)": "x\n" });
    await crab("push", dir);
    await rm(join(dir, ".claude/skills/s"), { recursive: true });
    expect((await crab("push", dir, [[/Removed/, "k"]])).said).not.toMatch(/newer version/);
  });

  it("test_r26_an_edited_script_in_codexs_copy_is_mentioned", async () => {
    const dir = await home(ordinary);
    await crab(PORT, dir);
    await rm(join(dir, ".claude/skills"), { recursive: true });
    await symlink("../.agents/skills", join(dir, ".claude/skills"));
    await writeFile(join(dir, ".agents/skills/review/scripts/run.sh"), "#!/bin/sh\necho edited\n");
    const got = await crab("push", dir, []);
    expect(got.said).toMatch(/skill review.*Codex/);
  });

  it("test_r29_a_port_where_all_is_skipped_writes_nothing", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
    const skip: Answers = [[/save all/, "s"]];
    const before = await snapshot(dir);
    expect((await crab(PORT, dir, skip)).said).toMatch(/store is empty/);
    expect(Object.keys(await snapshot(dir)).filter((p) => !p.startsWith(".hermitcrab"))).toEqual(Object.keys(before));
  });
});
