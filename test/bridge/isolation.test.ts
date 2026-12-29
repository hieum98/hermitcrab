import * as fc from "fast-check";
import { access, mkdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withTempHome } from "../../src/bridge/temp-home.ts";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { codexHome, home, leftovers, ordinary, snapshot } from "../helpers/homes.ts";

const exists = (path: string) => access(path).then(() => true, () => false);

describe("claude-code-to-codex, R1: nothing outside the temporary folder changes", () => {
  it("test_r1_temp_home_is_private_and_deleted", async () => {
    let seen = "";
    const got = await withTempHome(async (dir) => {
      seen = dir;
      expect(await exists(dir)).toBe(true);
      return 7;
    });
    expect(got).toBe(7);
    expect(seen).toContain("hermitcrab-");
    expect(await exists(seen)).toBe(false);
  });

  it("test_r1_temp_home_is_deleted_when_a_step_fails", async () => {
    let seen = "";
    await expect(withTempHome(async (dir) => {
      seen = dir;
      throw new Error("step failed");
    })).rejects.toThrow("step failed");
    expect(await exists(seen)).toBe(false);
  });

  it("test_r1_folders_left_by_a_killed_run_are_removed_later", async () => {
    const old = join(tmpdir(), "hermitcrab-old");
    const fresh = join(tmpdir(), "hermitcrab-fresh");
    await mkdir(join(old, "inside"), { recursive: true });
    await mkdir(fresh);
    const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000);
    await utimes(old, twoDaysAgo, twoDaysAgo);
    await withTempHome(async () => {});
    expect(await exists(old)).toBe(false);
    expect(await exists(fresh)).toBe(true);
    await rm(fresh, { recursive: true });
  });

  it("test_r1_collect_and_plan_leave_the_real_homes_alone", async () => {
    const dir = await home({ ...ordinary, ...codexHome });
    const before = await snapshot(dir);
    const setup = await collectClaudeCode(dir);
    const plan = await planCodex(setup, dir);
    expect(setup.files.size).toBeGreaterThan(0);
    expect(plan.changes.length).toBeGreaterThan(0);
    expect(await snapshot(dir)).toEqual(before);
    expect(await leftovers()).toEqual([]);
  });

  it("test_r1_a_broken_file_fails_cleanly", async () => {
    const dir = await home({ ...ordinary, ".claude.json": "{ not json" });
    const before = await snapshot(dir);
    const setup = await collectClaudeCode(dir);
    expect(setup.leftOut.some((l) => /\.claude\.json/.test(l.item))).toBe(true);
    expect(setup.files.has("rules/CLAUDE.md")).toBe(true);
    expect(await snapshot(dir)).toEqual(before);
    expect(await leftovers()).toEqual([]);
  });

  it("test_r1_property_any_home_stays_the_same", async () => {
    const name = fc.stringMatching(/^[a-z][a-z0-9-]{0,8}$/);
    const body = fc.string({ maxLength: 80 }).map((s) => `${s}\n`);
    await fc.assert(fc.asyncProperty(fc.dictionary(name, body, { minKeys: 1, maxKeys: 3, noNullPrototype: true }), async (rules) => {
      const dir = await home(Object.fromEntries(Object.entries(rules).map(([k, v]) => [`.claude/rules/${k}.md`, v])));
      const before = await snapshot(dir);
      const setup = await collectClaudeCode(dir);
      await planCodex(setup, dir);
      expect(setup.files.size).toBe(Object.keys(rules).length);
      expect(await snapshot(dir)).toEqual(before);
    }), { numRuns: 12, seed: 7 });
    expect(await leftovers()).toEqual([]);
  });

  it("test_r1_a_file_that_cannot_be_read_is_reported", async () => {
    const dir = await home({ ...ordinary, ".claude/rules/gone.md": { link: "nowhere.md" } });
    const setup = await collectClaudeCode(dir);
    expect(setup.leftOut.some((l) => l.item.includes("gone.md"))).toBe(true);
  });
});
