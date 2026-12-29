import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { about, crab, machine, memoryFolder, PORT, PULL, saved, withMemory, YES } from "../helpers/cli.ts";
import { codexHome, fill, home, KEY, ordinary, snapshot } from "../helpers/homes.ts";
import { codex, whatCodexSees } from "../helpers/real-codex.ts";

/** The home without Hermitcrab's own folder. */
const homeOnly = async (dir: string) => Object.fromEntries(Object.entries(await snapshot(dir)).filter(([path]) => !path.startsWith(".hermitcrab-machine")));
const withKey = { ...ordinary, ...codexHome, ".claude.json": JSON.stringify({ mcpServers: { gh: { command: "npx", args: ["-y", "gh-mcp"], env: { GITHUB_TOKEN: KEY } } } }) };

describe("claude-code-to-codex, R28: pull", () => {
  it("test_r28_shows_files_commands_and_losses_and_writes_only_after_a_yes", async () => {
    const dir = await withMemory({ ...withKey, ".claude/agents/tester.md": "---\nname: tester\ndescription: Runs the tests\ntools: Read\n---\nTest.\n" }, "Prefers tabs");
    await crab("push", dir);
    const before = await homeOnly(dir);
    const no = await crab(PULL, dir, [[/Write these/, "n"]]);
    expect(no.code).toBe(0);
    expect(no.said).toMatch(/nothing was (written|changed)/i);
    for (const shown of ["~/.codex/AGENTS.md", "~/.codex/config.toml", "~/.agents/skills/review/SKILL.md", "~/.agents/skills/review/scripts/run.sh", "~/.codex/agents/tester.toml", "npx -y gh-mcp"]) expect(no.said).toContain(shown);
    expect(no.said).toMatch(/subagent tester.*tools/);
    expect(await homeOnly(dir)).toEqual(before);
    const yes = await crab(PULL, dir);
    expect(yes.code).toBe(0);
    const agents = await readFile(join(dir, ".codex/AGENTS.md"), "utf8");
    expect(agents).toContain("Always answer in French.");
    expect(agents).toContain("- Prefers tabs");
  });

  it("test_r28_does_not_show_the_users_own_lines_from_codex", async () => {
    const dir = await home({ ...ordinary, ".codex/config.toml": `[mcp_servers.mine]\ncommand = "x"\nenv = { A = "${KEY}" }\n` });
    await crab("push", dir);
    const got = await crab(PULL, dir);
    expect(got.said).toContain("~/.codex/config.toml");
    expect(got.said).not.toContain(KEY);
    expect(got.said).not.toContain("mcp_servers.mine");
  });

  it("test_r28_names_the_keys_the_shell_has_to_hold", async () => {
    const dir = await home(withKey);
    await crab("push", dir);
    expect((await crab(PULL, dir, [[/Write/, "n"]])).said).toMatch(/GITHUB_TOKEN.*not set/);
    const set = await crab(PULL, dir, [[/Write/, "n"]], { env: { GITHUB_TOKEN: KEY } });
    expect(set.said).not.toMatch(/GITHUB_TOKEN.*not set/);
    expect(set.said).not.toContain(KEY);
  });

  it("test_r28_an_empty_store_says_what_to_do", async () => {
    const dir = await home(codexHome);
    const got = await crab(PULL, dir, []);
    expect(got.code).toBe(2);
    expect(got.said).toMatch(/hermitcrab push/);
    expect(await homeOnly(dir)).toEqual(await snapshot(await home(codexHome)));
  });

  it("test_r28_other_names_are_refused", async () => {
    const dir = await home(ordinary);
    for (const bad of ["pull --to gemini", "pull", "push --from codex", "port --from claude-code", "port --to codex", "nonsense"]) {
      const got = await crab(bad, dir, []);
      expect([bad, got.code]).toEqual([bad, 1]);
      expect(got.said).not.toBe("");
    }
  });
});

describe("claude-code-to-codex, R29: port, status, undo", () => {
  it("test_r29_port_does_both_and_the_real_codex_reads_it", async () => {
    const dir = await withMemory(withKey, "Prefers tabs", "Works on compilers");
    const got = await crab(PORT, dir);
    expect(got.code).toBe(0);
    expect((await saved(dir)).setup.size).toBe(7);
    const seen = await whatCodexSees(dir);
    for (const wanted of ["Always answer in French.", "Prefer small commits.", "Prefers tabs", "about-me", "review", "fix"]) expect(seen).toContain(wanted);
    expect(await codex(dir, ["mcp", "list"])).toMatch(/gh[\s\S]*mine/);
  });

  it("test_r29_status_lists_changes_and_writes_nothing", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs");
    const before = await snapshot(dir);
    const first = await crab("status", dir, []);
    expect(first.code).toBe(0);
    expect(first.said).toContain("rule git");
    expect(await snapshot(dir)).toEqual(before);
    await crab(PORT, dir);
    const settled = await snapshot(dir);
    const clean = await crab("status", dir, []);
    expect(clean).toMatchObject({ code: 0, asked: [] });
    expect(clean.said).toMatch(/nothing (has )?changed/i);
    await fill(dir, { ".claude/rules/git.md": "Prefer tiny commits.\n" });
    const edited = await crab("status", dir, []);
    expect(edited.said).toContain("rule git");
    expect(edited.said).not.toContain("skill review");
    await fill(dir, { ".claude/rules/git.md": "Prefer small commits.\n" });
    expect(await snapshot(dir)).toEqual(settled);
  });

  it("test_r29_undo_takes_back_the_last_pull", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
    const before = await homeOnly(dir);
    await crab(PORT, dir);
    expect(await homeOnly(dir)).not.toEqual(before);
    const no = await crab("undo", dir, [[/Put back/, "n"]]);
    expect(no.code).toBe(0);
    expect(await homeOnly(dir)).not.toEqual(before);
    const got = await crab("undo", dir);
    expect(got.code).toBe(0);
    expect(got.said).toContain("~/.codex/AGENTS.md");
    expect(await homeOnly(dir)).toEqual(before);
    const again = await crab("undo", dir, []);
    expect(again).toMatchObject({ code: 0, asked: [] });
    expect(again.said).toMatch(/nothing to undo/i);
    expect((await saved(dir)).setup.size).toBe(7); // the store stays
  });

  it("test_r29_undo_names_a_file_the_user_edited_since", async () => {
    const dir = await home({ ...ordinary, ...codexHome });
    await crab(PORT, dir);
    await writeFile(join(dir, ".codex/AGENTS.md"), "Mine now.\n");
    const got = await crab("undo", dir);
    expect(got.said).toMatch(/AGENTS\.md.*(edited|changed)|(edited|changed)[\s\S]*AGENTS\.md/i);
    expect(await readFile(join(dir, ".codex/AGENTS.md"), "utf8")).toBe("Mine now.\n");
  });
});

describe("claude-code-to-codex, R30: a second run", () => {
  it("test_r30_nothing_changed_writes_nothing", async () => {
    const dir = await withMemory({ ...withKey }, "Prefers tabs", "Works on compilers");
    await crab(PORT, dir);
    const before = await snapshot(dir);
    for (const command of ["push", PULL, PORT]) {
      const got = await crab(command, dir, [], { now: "2027-02-01T10:00:00Z" });
      expect([command, got.code, got.asked]).toEqual([command, 0, []]);
      expect(got.said).toMatch(/nothing (has )?changed/i);
    }
    expect(await snapshot(dir)).toEqual(before);
  });

  it("test_r30_a_moved_line_is_no_change", async () => {
    const dir = await withMemory({}, "Prefers tabs", "Works on compilers", "Has a dog");
    await crab("push", dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Has a dog", "Prefers tabs", "Works on compilers") });
    expect(await crab("push", dir, [])).toMatchObject({ code: 0, asked: [] });
  });

  it("test_r30_one_skill_and_one_fact_give_two_changes", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs over spaces in code", "Works on compilers");
    await crab(PORT, dir);
    await fill(dir, { ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: Review a diff\n---\nLook at the tests first.\n", [`${memoryFolder(dir)}/me.md`]: about("Prefers four spaces over tabs in code", "Works on compilers") });
    const push = await crab("push", dir, YES, { now: "2027-01-10T10:00:00Z" });
    expect(push.asked).toHaveLength(2);
    expect(push.said).toMatch(/\b2 changes\b/);
    const pull = await crab(PULL, dir, YES, { now: "2027-01-10T10:00:00Z" });
    expect(pull.asked).toEqual([expect.stringMatching(/Write these 2 changes/)]);
    expect(await readFile(join(dir, ".agents/skills/review/SKILL.md"), "utf8")).toContain("Look at the tests first.");
    const agents = await readFile(join(dir, ".codex/AGENTS.md"), "utf8");
    expect(agents).toContain("Prefers four spaces over tabs in code");
    expect(agents).not.toContain("Prefers tabs over spaces in code");
  });

  it("test_r30_something_removed_everywhere_leaves_codex_too", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
    await crab(PORT, dir);
    await rm(join(dir, ".claude/skills/review"), { recursive: true });
    const got = await crab(PORT, dir, [[/Removed on this computer/, "e"], [/Write these 2 changes/, "y"]]);
    expect(got.code).toBe(0);
    expect(await stat(join(dir, ".agents/skills/review")).catch(() => null)).toBeNull();
    expect(await stat(join(dir, ".agents/skills/mine/SKILL.md"))).toBeTruthy();
  });

  it("test_r30_an_edit_the_user_made_in_codex_stays", async () => {
    const dir = await home({ ...ordinary, ...codexHome });
    await crab(PORT, dir);
    await writeFile(join(dir, ".agents/skills/review/SKILL.md"), "---\nname: review\ndescription: Mine\n---\nMine.\n");
    await fill(dir, { ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: Review a diff\n---\nNew.\n" });
    const got = await crab(PORT, dir);
    expect(got.said).toMatch(/skill review.*You edited/);
    expect(await readFile(join(dir, ".agents/skills/review/SKILL.md"), "utf8")).toContain("Mine.");
    expect(await stat(join(machine(dir), "lock")).catch(() => null)).toBeNull();
  });
});
