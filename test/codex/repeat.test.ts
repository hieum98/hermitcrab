import * as fc from "fast-check";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { applyPlan, codexHome, fill, home, ordinary, text, type Tree } from "../helpers/homes.ts";

async function firstRun(claude: Tree, codex: Tree) {
  const from = await home(claude);
  const to = await home(codex);
  const plan = await planCodex(await collectClaudeCode(from), to);
  expect(plan.changes.length).toBeGreaterThan(0);
  return { from, to, written: await applyPlan(plan, to) };
}

describe("claude-code-to-codex, R8: running twice", () => {
  it.each([["an empty Codex", {}], ["the user's own Codex files", codexHome]])("test_r8_second_run_changes_nothing_with_%s", async (_n, codex) => {
    const { from, to, written } = await firstRun(ordinary, codex);
    const again = await planCodex(await collectClaudeCode(from), to, written);
    expect(again.changes).toEqual([]);
  });

  it("test_r8_property_any_setup_settles_after_one_run", async () => {
    const name = fc.stringMatching(/^[a-z][a-z0-9]{0,6}$/);
    const line = fc.stringMatching(/^[A-Za-z0-9 .,'"#*_`<>:-]{1,40}$/);
    const setup = fc.record({ rules: fc.dictionary(name, line, { maxKeys: 3 }), skills: fc.dictionary(name, line, { minKeys: 1, maxKeys: 2 }), servers: fc.dictionary(name, line, { maxKeys: 2 }) });
    await fc.assert(fc.asyncProperty(setup, async ({ rules, skills, servers }) => {
      const claude: Tree = { ".claude.json": JSON.stringify({ mcpServers: Object.fromEntries(Object.entries(servers).map(([k, v]) => [k, { command: "run", args: [v] }])) }) };
      for (const [k, v] of Object.entries(rules)) claude[`.claude/rules/${k}.md`] = `${v}\n`;
      for (const [k, v] of Object.entries(skills)) claude[`.claude/skills/${k}/SKILL.md`] = `---\nname: ${k}\ndescription: made up\n---\n${v}\n`;
      const { from, to, written } = await firstRun(claude, codexHome);
      expect((await planCodex(await collectClaudeCode(from), to, written)).changes).toEqual([]);
    }), { numRuns: 10, seed: 3 });
  });
});

describe("claude-code-to-codex, R9: later runs show only what changed", () => {
  it("test_r9_one_edited_skill_is_the_only_change", async () => {
    const { from, to, written } = await firstRun(ordinary, codexHome);
    await fill(from, { ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: Review a diff\n---\nEdited.\n" });
    const plan = await planCodex(await collectClaudeCode(from), to, written);
    expect(plan.changes.map((c) => [c.action, c.path])).toEqual([["update", ".agents/skills/review/SKILL.md"]]);
    expect(text(plan.changes[0]?.after)).toContain("Edited.");
  });

  it("test_r9_a_removed_skill_is_the_only_removal", async () => {
    const { from, to, written } = await firstRun(ordinary, codexHome);
    await rm(join(from, ".claude/skills/review"), { recursive: true });
    const plan = await planCodex(await collectClaudeCode(from), to, written);
    expect(plan.changes.map((c) => [c.action, c.path]).sort()).toEqual([
      ["delete", ".agents/skills/review/SKILL.md"], ["delete", ".agents/skills/review/scripts/run.sh"],
    ]);
  });

  it("test_r9_a_removed_server_leaves_the_users_own", async () => {
    const { from, to, written } = await firstRun(ordinary, codexHome);
    await fill(from, { ".claude.json": "{}" });
    const plan = await planCodex(await collectClaudeCode(from), to, written);
    expect(plan.changes.map((c) => c.path)).toEqual([".codex/config.toml"]);
    expect(text(plan.changes[0]?.after)).toBe(codexHome[".codex/config.toml"]);
  });

  it("test_r9_our_part_of_a_shared_file_edited_by_the_user_is_kept", async () => {
    const { from, to, written } = await firstRun(ordinary, codexHome);
    const now = text(await readFile(join(to, ".codex/AGENTS.md")));
    await fill(to, { ".codex/AGENTS.md": now.replace("Prefer small commits.", "Prefer tiny commits.") });
    await fill(from, { ".claude/rules/git.md": "Prefer big commits.\n" });
    const plan = await planCodex(await collectClaudeCode(from), to, written);
    expect(plan.changes).toEqual([]);
    expect(plan.leftOut.some((l) => l.item.includes("AGENTS.md") && /edited/.test(l.reason))).toBe(true);
  });

  it("test_r9_text_the_user_adds_around_our_part_is_no_problem", async () => {
    const { from, to, written } = await firstRun(ordinary, codexHome);
    const now = text(await readFile(join(to, ".codex/AGENTS.md")));
    await fill(to, { ".codex/AGENTS.md": `Before.\n${now}After.\n` });
    await fill(from, { ".claude/rules/git.md": "Prefer big commits.\n" });
    const plan = await planCodex(await collectClaudeCode(from), to, written);
    const after = text(plan.changes[0]?.after);
    expect(plan.changes.map((c) => c.path)).toEqual([".codex/AGENTS.md"]);
    expect(after.startsWith("Before.\n")).toBe(true);
    expect(after.endsWith("After.\n")).toBe(true);
    expect(after).toContain("Prefer big commits.");
    expect(after).not.toContain("Prefer small commits.");
  });

  it("test_r9_a_file_the_user_edited_since_is_kept", async () => {
    const { from, to, written } = await firstRun(ordinary, codexHome);
    await fill(to, { ".agents/skills/review/SKILL.md": "---\nname: review\ndescription: edited in Codex\n---\nMine now.\n" });
    await fill(from, { ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: Review a diff\n---\nEdited.\n" });
    const plan = await planCodex(await collectClaudeCode(from), to, written);
    expect(plan.changes).toEqual([]);
    expect(plan.leftOut.some((l) => l.item.includes("review") && /edited/.test(l.reason))).toBe(true);
  });
});
