// Links in projects at odd moments, and Codex's size limit.
import { cp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyPlan, undoLast } from "../../src/apply/apply.ts";
import { planLinks } from "../../src/connectors/codex/links.ts";
import type { Change } from "../../src/core/types.ts";
import { machine } from "../helpers/cli.ts";
import { fill, home } from "../helpers/homes.ts";
import { press } from "../helpers/press.ts";
import { account, quick } from "../helpers/projects.ts";

const read = (dir: string, path: string) => readFile(join(dir, path), "utf8").catch(() => "");

describe("real-setup, R10 and R11: links, once more", () => {
  const change = (path: string): Change => ({ path, action: "create", before: null, after: new TextEncoder().encode("CLAUDE.md"), link: "CLAUDE.md", executable: false, why: "", runs: [] });

  it("test_r11_a_deleted_link_stays_known_when_the_undo_is_cut_off", async () => {
    const start = await home({ "app/CLAUDE.md": "x\n", "web/CLAUDE.md": "x\n" });
    const places = { home: start, machine: machine(start) };
    await applyPlan({ target: "codex", changes: ["app", "web"].map((name) => change(join(start, name, "AGENTS.md"))), leftOut: [] }, places);
    await rm(join(start, "app/AGENTS.md"));
    // The same state as after a cut: the undo was noted, and its first step was done.
    const kept = join(await home(), "machine");
    await cp(places.machine, kept, { recursive: true });
    await undoLast(places);
    const [run = ""] = (await import("node:fs")).readdirSync(join(places.machine, "runs"));
    const file = join("runs", run, "manifest.json");
    const after = JSON.parse(await readFile(join(places.machine, file), "utf8")) as { state: string };
    expect(after.state).toBe("undone");
    await fill(places.machine, { [file]: JSON.stringify({ ...after, state: "undoing" }), "written.json": await readFile(join(kept, "written.json"), "utf8") });
    await press("undo", start, [], { env: quick(start) });
    expect(Object.keys(JSON.parse(await readFile(join(places.machine, "written.json"), "utf8")) as object)).toEqual([join(start, "app/AGENTS.md")]);
  });

  it("test_r9_something_that_appears_at_the_very_moment_stays", async () => {
    const dir = await home({ "app/CLAUDE.md": "x\n" });
    const fs = (await import("node:fs")).default;
    const { syncBuiltinESMExports } = await import("node:module");
    const real = fs.promises.symlink;
    fs.promises.symlink = async (target, path, type) => {
      await fill(dir, { "app/AGENTS.md": "mine\n" });
      return real(target, path, type);
    };
    syncBuiltinESMExports();
    try {
      await expect(applyPlan({ target: "codex", changes: [change(join(dir, "app/AGENTS.md"))], leftOut: [] }, { home: dir, machine: machine(dir) })).rejects.toThrow(/Writing stopped/);
    } finally {
      fs.promises.symlink = real;
      syncBuiltinESMExports();
    }
    expect(await read(dir, "app/AGENTS.md")).toBe("mine\n");
  });
});

describe("real-setup, R12: the limit, once more", () => {
  it("test_r12_an_override_above_counts_and_nothing_left_is_said", async () => {
    const kb = (n: number) => "0123456789abcde\n".repeat(64 * n);
    const dir = await home({ "a/.git/HEAD": "x\n", "a/AGENTS.md": kb(1), "a/AGENTS.override.md": kb(30), "a/in/CLAUDE.md": kb(5), "b/.git/HEAD": "x\n", "b/CLAUDE.md": kb(40), "b/in/CLAUDE.md": kb(5) });
    await fill(dir, { ".claude.json": account(["a/in", "b", "b/in"].map((name) => join(dir, name))) });
    const { limits } = await planLinks(dir, {}, [], false);
    const said = (name: string) => (limits.get(join(dir, name, "AGENTS.md")) ?? []).map(({ reason }) => reason).join("\n");
    expect(said("a/in")).toMatch(/35 KB.*doesn't get the end/);
    expect(said("b/in")).toMatch(/folders above.*gets nothing of this file/);
  });
});
