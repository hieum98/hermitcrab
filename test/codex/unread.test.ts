// What can't be read is never taken for removed.
import { rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { applyPlan as simpleApply, home, ordinary } from "../helpers/homes.ts";

describe("claude-code-to-codex, G5: more that can't be read is never removed", () => {
  const start = async () => {
    const from = await home({ ...ordinary, ".claude/CLAUDE.md": "Main.\n@extra.md\n", ".claude/extra.md": "Extra.\n" });
    const to = await home();
    return { from, to, written: await simpleApply(await planCodex(await collectClaudeCode(from), to), to) };
  };
  it.each([
    ["a file inside a skill", ".claude/skills/review/scripts/run.sh"],
    ["a skill's folder", ".claude/skills/review"],
    ["the main file", ".claude/CLAUDE.md"],
  ])("test_r9_%s_that_became_a_link_to_nothing", async (_what, path) => {
    const { from, to, written } = await start();
    await rm(join(from, path), { recursive: true });
    await symlink("nowhere", join(from, path));
    const p = await planCodex(await collectClaudeCode(from), to, written);
    expect(p.changes).toEqual([]);
    expect(p.leftOut.length).toBeGreaterThan(0);
  });

  it("test_r9_a_pulled_in_file_that_is_not_text", async () => {
    const { from, to, written } = await start();
    await writeFile(join(from, ".claude/extra.md"), Buffer.from([0xff, 0xfe, 0xd8]));
    const p = await planCodex(await collectClaudeCode(from), to, written);
    expect(p.changes).toEqual([]);
    expect(p.leftOut.some((l) => l.item === "@extra.md")).toBe(true);
  });
});
