// Writing and undo in odd situations.
import { chmod, lstat, readFile, readlink, rmdir, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyPlan, undoLast } from "../../src/apply/apply.ts";
import type { Change, Plan } from "../../src/core/types.ts";
import { home, sha, snapshot, text } from "../helpers/homes.ts";

const failure = async (fn: () => Promise<unknown>) => fn().then(() => null, (error: Error & { code?: string }) => error);
const change = async (dir: string, path: string, after: string | null, more: Partial<Change> = {}): Promise<Change> => {
  const now = await readFile(join(dir, path)).catch(() => null);
  return { path, action: after === null ? "delete" : now ? "update" : "create", before: now ? sha(now) : null, after: after === null ? null : new TextEncoder().encode(after), executable: false, why: "test", runs: [], ...more };
};
const plan = (...changes: Change[]): Plan => ({ target: "codex", changes, leftOut: [] });
const places = async (tree = {}) => ({ home: await home(tree), machine: await home() });

describe("claude-code-to-codex, G3, G6, G10, G11, G14: writing and undo", () => {
  it("test_r22_undo_makes_a_missing_folder_again", async () => {
    const at = await places({ "s/a.txt": "one", "b.txt": "two" });
    await applyPlan(plan(await change(at.home, "s/a.txt", null), await change(at.home, "b.txt", "new")), at);
    await rmdir(join(at.home, "s"));
    expect(await undoLast(at)).toEqual({ restored: ["s/a.txt", "b.txt"], skipped: [] });
    expect(text(await readFile(join(at.home, "s/a.txt")))).toBe("one");
  });

  it("test_r22_one_damaged_backup_does_not_stop_the_rest", async () => {
    const at = await places({ "a.txt": "one", "b.txt": "two" });
    const { run } = await applyPlan(plan(await change(at.home, "a.txt", "new"), await change(at.home, "b.txt", "new")), at);
    await writeFile(join(at.machine, "runs", run, "files/0"), "garbage");
    expect(await undoLast(at)).toEqual({ restored: ["b.txt"], skipped: ["a.txt"] });
    expect(text(await readFile(join(at.home, "a.txt")))).toBe("new");
    expect(await undoLast(at)).toBeNull();
  });

  it("test_r8_a_script_that_may_no_longer_run_settles", async () => {
    const at = await places({ "run.sh": "echo" });
    await chmod(join(at.home, "run.sh"), 0o755);
    await applyPlan(plan(await change(at.home, "run.sh", "echo")), at);
    expect((await stat(join(at.home, "run.sh"))).mode & 0o777).toBe(0o644);
    await undoLast(at);
    expect((await stat(join(at.home, "run.sh"))).mode & 0o777).toBe(0o755);
    await applyPlan(plan(await change(at.home, "run.sh", "echo 2", { shared: true })), at);
    expect((await stat(join(at.home, "run.sh"))).mode & 0o777).toBe(0o755);
  });

  it("test_r21_an_edit_made_while_writing_is_kept", async () => {
    const at = await places({ "a.txt": "one", "b.txt": "two" });
    const p = plan(await change(at.home, "a.txt", "new"), await change(at.home, "b.txt", "new"));
    const { writeFileSync } = await import("node:fs");
    const error = await failure(() => applyPlan(p, at, { beforeWrite: (n) => { if (n === 1) writeFileSync(join(at.home, "b.txt"), "mine"); } }));
    expect(error?.code).toBe("failed");
    expect(error?.message).toContain("b.txt");
    expect(error?.message).not.toMatch(/every file/i);
    expect([text(await readFile(join(at.home, "a.txt"))), text(await readFile(join(at.home, "b.txt")))]).toEqual(["one", "mine"]);
  });

  it("test_r22_a_link_to_a_file_that_is_not_there_yet_stays_a_link", async () => {
    const at = await places({ "dot/keep": "" });
    await symlink("dot/new/config.toml", join(at.home, "config.toml"));
    await applyPlan(plan(await change(at.home, "config.toml", "made")), at);
    expect(text(await readFile(join(at.home, "dot/new/config.toml")))).toBe("made");
    expect(await readlink(join(at.home, "config.toml"))).toBe("dot/new/config.toml");
    await undoLast(at);
    expect((await lstat(join(at.home, "config.toml"))).isSymbolicLink()).toBe(true);
    expect(Object.keys(await snapshot(at.home))).toEqual(["config.toml", "dot/keep"]);
  });

  it("test_r22_an_empty_plan_is_not_a_run", async () => {
    const at = await places({ "a.txt": "one" });
    await applyPlan(plan(await change(at.home, "a.txt", "two")), at);
    await applyPlan(plan(), at);
    expect((await undoLast(at))?.restored).toEqual(["a.txt"]);
  });
});
