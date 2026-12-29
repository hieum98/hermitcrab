import { spawnSync } from "node:child_process";
import * as fc from "fast-check";
import { chmod, lstat, mkdir, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyPlan, readWritten, recover, undoLast } from "../../src/apply/apply.ts";
import type { Change, Plan } from "../../src/core/types.ts";
import { fill, home, sha, snapshot, text, type Tree } from "../helpers/homes.ts";

/** A plan from what a home holds now to what it should hold. Null means the file goes. */
async function planFor(dir: string, wanted: Record<string, string | null>, executable = false): Promise<Plan> {
  const changes: Change[] = [];
  for (const [path, after] of Object.entries(wanted)) {
    const now = await readFile(join(dir, path)).catch(() => null);
    changes.push({ path, action: after === null ? "delete" : now ? "update" : "create", before: now ? sha(now) : null, after: after === null ? null : new TextEncoder().encode(after), executable, why: "test", runs: [] });
  }
  return { target: "codex", changes, leftOut: [] };
}
async function places(tree: Tree = {}) {
  return { home: await home(tree), machine: await home() };
}
const modes = async (dir: string, prefix = ""): Promise<Record<string, number>> => {
  const out: Record<string, number> = {};
  for (const name of await readdir(join(dir, prefix))) {
    const path = join(prefix, name);
    const info = await lstat(join(dir, path));
    out[path] = info.mode & 0o777;
    if (info.isDirectory()) Object.assign(out, await modes(dir, path));
  }
  return out;
};
const failure = async (fn: () => Promise<unknown>) => fn().then(() => null, (error: Error & { code?: string }) => error);

describe("claude-code-to-codex, R21: writing a plan", () => {
  it("test_r21_writes_everything_and_remembers_it", async () => {
    const at = await places({ "a.txt": "old", "c.txt": "bye" });
    await applyPlan(await planFor(at.home, { "a.txt": "new", "deep/b.txt": "made", "c.txt": null }), at);
    expect(text(await readFile(join(at.home, "a.txt")))).toBe("new");
    expect(text(await readFile(join(at.home, "deep/b.txt")))).toBe("made");
    expect((await readdir(at.home)).sort()).toEqual(["a.txt", "deep"]);
    expect(await readWritten(at.machine)).toEqual({ "a.txt": sha("new"), "deep/b.txt": sha("made") });
  });

  it("test_r21_a_file_changed_since_the_plan_stops_everything", async () => {
    const at = await places({ "a.txt": "old", "b.txt": "old" });
    const plan = await planFor(at.home, { "a.txt": "new", "b.txt": "new" });
    await fill(at.home, { "b.txt": "edited meanwhile" });
    const before = await snapshot(at.home);
    const error = await failure(() => applyPlan(plan, at));
    expect(error?.code).toBe("changed");
    expect(error?.message).toContain("b.txt");
    expect(await snapshot(at.home)).toEqual(before);
  });

  it("test_r21_a_file_that_appeared_since_the_plan_stops_everything", async () => {
    const at = await places();
    const plan = await planFor(at.home, { "a.txt": "new" });
    await fill(at.home, { "a.txt": "someone else's" });
    expect((await failure(() => applyPlan(plan, at)))?.code).toBe("changed");
    expect(text(await readFile(join(at.home, "a.txt")))).toBe("someone else's");
  });

  it.each([0, 1, 2, 3])("test_r21_a_failure_at_step_%s_puts_everything_back", async (step) => {
    const at = await places({ "a.txt": "old", "b.txt": "old", "z.txt": "bye" });
    const before = [await snapshot(at.home), await modes(at.home)];
    const plan = await planFor(at.home, { "a.txt": "new", "b.txt": "new", "deep/er/c.txt": "new", "z.txt": null });
    const error = await failure(() => applyPlan(plan, at, { beforeWrite: (n) => { if (n === step) throw new Error("disk full"); } }));
    expect(error?.code).toBe("failed");
    expect(error?.message).toMatch(/put back/);
    expect([await snapshot(at.home), await modes(at.home)]).toEqual(before);
    expect(await readWritten(at.machine)).toEqual({});
    expect(await undoLast(at)).toBeNull();
  });

  it("test_r21_a_linked_file_is_written_where_it_really_stands", async () => {
    const at = await places({ "dotfiles/config.toml": "old" });
    await mkdir(join(at.home, ".codex"));
    await symlink(join(at.home, "dotfiles/config.toml"), join(at.home, ".codex/config.toml"));
    await applyPlan(await planFor(at.home, { ".codex/config.toml": "new" }), at);
    expect((await lstat(join(at.home, ".codex/config.toml"))).isSymbolicLink()).toBe(true);
    expect(text(await readFile(join(at.home, "dotfiles/config.toml")))).toBe("new");
    await undoLast(at);
    expect(text(await readFile(join(at.home, "dotfiles/config.toml")))).toBe("old");
  });

  it("test_r21_permissions_stay_and_scripts_can_run", async () => {
    const at = await places({ "a.txt": "old" });
    await chmod(join(at.home, "a.txt"), 0o640);
    await applyPlan(await planFor(at.home, { "a.txt": "new" }), at);
    expect((await stat(join(at.home, "a.txt"))).mode & 0o777).toBe(0o640);
    await applyPlan(await planFor(at.home, { "run.sh": "echo" }, true), at);
    expect((await stat(join(at.home, "run.sh"))).mode & 0o100).toBe(0o100);
  });

  it("test_r21_a_path_out_of_the_home_is_refused", async () => {
    const at = await places();
    const plan = await planFor(at.home, { "a.txt": "x" });
    plan.changes[0] = { ...(plan.changes[0] as Change), path: "../out.txt" };
    expect((await failure(() => applyPlan(plan, at)))?.code).toBe("unsafe-path");
  });
});

describe("claude-code-to-codex, R22: undo", () => {
  it("test_r22_puts_back_every_byte_and_permission", async () => {
    const at = await places({ "a.txt": "old", "gone.txt": "bye", "keep/k.txt": "k" });
    await chmod(join(at.home, "gone.txt"), 0o600);
    const before = [await snapshot(at.home), await modes(at.home)];
    await applyPlan(await planFor(at.home, { "a.txt": "new", "x/y/b.txt": "made", "gone.txt": null }), at);
    expect(await snapshot(at.home)).not.toEqual(before[0]);
    expect((await undoLast(at))?.skipped).toEqual([]);
    expect([await snapshot(at.home), await modes(at.home)]).toEqual(before);
    expect(await readWritten(at.machine)).toEqual({});
    expect(await undoLast(at)).toBeNull();
  });

  it("test_r22_a_file_edited_since_is_left_alone_and_named", async () => {
    const at = await places({ "a.txt": "old", "b.txt": "old" });
    await applyPlan(await planFor(at.home, { "a.txt": "new", "b.txt": "new" }), at);
    await fill(at.home, { "a.txt": "my edit" });
    const got = await undoLast(at);
    expect(got).toEqual({ restored: ["b.txt"], skipped: ["a.txt"] });
    expect(text(await readFile(join(at.home, "a.txt")))).toBe("my edit");
    expect(text(await readFile(join(at.home, "b.txt")))).toBe("old");
  });

  it("test_r22_two_runs_are_undone_one_by_one", async () => {
    const at = await places({ "a.txt": "1" });
    await applyPlan(await planFor(at.home, { "a.txt": "2" }), at);
    await applyPlan(await planFor(at.home, { "a.txt": "3" }), at);
    await undoLast(at);
    expect(text(await readFile(join(at.home, "a.txt")))).toBe("2");
    expect(await readWritten(at.machine)).toEqual({ "a.txt": sha("2") });
    await undoLast(at);
    expect(text(await readFile(join(at.home, "a.txt")))).toBe("1");
  });

  it("test_r22_a_folder_the_user_put_something_in_stays", async () => {
    const at = await places();
    await applyPlan(await planFor(at.home, { "d/a.txt": "new" }), at);
    await writeFile(join(at.home, "d/mine.txt"), "mine");
    await undoLast(at);
    expect(Object.keys(await snapshot(at.home))).toEqual(["d/mine.txt"]);
  });

  it("test_r22_backups_are_readable_only_by_the_user", async () => {
    const at = await places({ "a.txt": "SECRETISH" });
    await applyPlan(await planFor(at.home, { "a.txt": "new" }), at);
    const all = await modes(at.machine);
    expect(Object.keys(all).length).toBeGreaterThan(2);
    for (const mode of Object.values(all)) expect(mode & 0o077).toBe(0);
  });

  it("test_r22_property_apply_then_undo_is_nothing", async () => {
    const path = fc.constantFrom("a", "b", "d/a", "d/e/f", "g");
    const body = fc.string({ maxLength: 12 });
    await fc.assert(fc.asyncProperty(fc.dictionary(path, body, { noNullPrototype: true }), fc.dictionary(path, fc.option(body), { minKeys: 1, noNullPrototype: true }), async (now, wanted) => {
      const at = await places(now);
      const before = [await snapshot(at.home), await modes(at.home)];
      const possible = Object.fromEntries(Object.entries(wanted).filter(([p, v]) => v !== null || p in now));
      const plan = await planFor(at.home, possible);
      if (plan.changes.length === 0) return;
      await applyPlan(plan, at);
      for (const [p, v] of Object.entries(possible)) expect(await readFile(join(at.home, p), "utf8").catch(() => null)).toBe(v);
      await undoLast(at);
      expect([await snapshot(at.home), await modes(at.home)]).toEqual(before);
    }), { seed: 8, numRuns: 40 });
  });
});

describe("claude-code-to-codex, R33: a run cut off while writing", () => {
  it.each([0, 1, 2, 3])("test_r33_cut_off_before_write_%s_is_put_back_by_the_next_run", async (at) => {
    const place = await places({ "a.txt": "old", "z.txt": "bye" });
    const before = [await snapshot(place.home), await modes(place.home)];
    const plan = await planFor(place.home, { "a.txt": "new", "d/b.txt": "made", "e.txt": "made", "z.txt": null });
    const json = JSON.stringify(plan, (key, value: unknown) => (key === "after" && value ? Buffer.from(Object.values(value as object) as number[]).toString("base64") : value));
    const died = spawnSync(process.execPath, [new URL("../helpers/crash.ts", import.meta.url).pathname, place.home, place.machine, String(at), json], { encoding: "utf8" });
    expect([died.signal, died.stdout]).toEqual(["SIGKILL", ""]);
    expect(await recover(place)).toHaveLength(at);
    expect([await snapshot(place.home), await modes(place.home)]).toEqual(before);
    expect(await recover(place)).toEqual([]);
    expect(await undoLast(place)).toBeNull();
  });

  it("test_r33_a_half_written_file_beside_the_target_is_removed", async () => {
    const place = await places({ "a.txt": "old" });
    const json = JSON.stringify(await planFor(place.home, { "a.txt": "new" }), (key, value: unknown) => (key === "after" && value ? Buffer.from(Object.values(value as object) as number[]).toString("base64") : value));
    spawnSync(process.execPath, [new URL("../helpers/crash.ts", import.meta.url).pathname, place.home, place.machine, "0", json]);
    await fill(place.home, { "a.txt.hermitcrab-0123abcd": "ne", "a.txt.hermitcrab-notes": "mine" });
    await recover(place);
    expect((await readdir(place.home)).sort()).toEqual(["a.txt", "a.txt.hermitcrab-notes"]);
  });
});
