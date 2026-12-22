// Tests for what the fresh review of milestone 2 found. Named by requirement and flag.
import { spawn, spawnSync } from "node:child_process";
import { chmod, lstat, mkdir, readdir, readFile, readlink, rm, rmdir, stat, symlink, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyPlan, undoLast } from "../../src/apply/apply.ts";
import { matchFacts } from "../../src/core/match.ts";
import type { Change, Contents, Fact, Found, Plan, SetupEntry } from "../../src/core/types.ts";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { withLock } from "../../src/machine/folder.ts";
import { localStore } from "../../src/stores/local.ts";
import { applyPlan as simpleApply, fill, home, ordinary, sha, snapshot, text } from "./homes.ts";

const entry = (t: string): SetupEntry => ({ bytes: new TextEncoder().encode(t), executable: false });
const src = (ref: string) => ({ ai: "claude-code", ref, date: "2026-12-22" });
const fact = (id: string, t: string, more: Partial<Fact> = {}): Fact => ({ id, text: t, kind: "preference", scope: "all", home: "personal", status: "active", sources: [src("a.md#0")], approved: "2026-12-22", updated: "2026-12-22", replaces: [], ...more });
const found = (t: string, ref = "b.md#0", more: Partial<Found> = {}): Found => ({ text: t, kind: "preference", scope: "all", source: src(ref), ...more });
const contents = (files: Record<string, string>, facts: Fact[] = []): Pick<Contents, "setup" | "keys" | "facts"> => ({ setup: new Map(Object.entries(files).map(([k, v]) => [k, entry(v)])), keys: [], facts });
const none = { general: [], personal: [] };
const failure = async (fn: () => Promise<unknown>) => fn().then(() => null, (error: Error & { code?: string }) => error);
const change = async (dir: string, path: string, after: string | null, more: Partial<Change> = {}): Promise<Change> => {
  const now = await readFile(join(dir, path)).catch(() => null);
  return { path, action: after === null ? "delete" : now ? "update" : "create", before: now ? sha(now) : null, after: after === null ? null : new TextEncoder().encode(after), executable: false, why: "test", runs: [], ...more };
};
const plan = (...changes: Change[]): Plan => ({ target: "codex", changes, leftOut: [] });
const places = async (tree = {}) => ({ home: await home(tree), machine: await home() });

describe("G1 and G2: two computers save facts", () => {
  it("test_r20_an_edit_on_one_side_survives", async () => {
    const store = localStore(await home());
    const base = await store.write(contents({}, [fact("1", "Works at A")]), none);
    await store.write(contents({}, [fact("1", "Works at B")]), base);
    await store.write(contents({}, [fact("1", "Works at A"), fact("2", "Likes tea")]), base);
    const got = await store.read();
    expect(got.facts.map((f) => f.text)).toEqual(["Works at B", "Likes tea"]);
    expect(got.factClashes ?? []).toEqual([]);
  });

  it("test_r20_two_edits_of_one_fact_come_back_as_a_clash", async () => {
    const store = localStore(await home());
    const base = await store.write(contents({}, [fact("1", "Works at A")]), none);
    await store.write(contents({}, [fact("1", "Works at B")]), base);
    await store.write(contents({}, [fact("1", "Works at C")]), base);
    expect((await store.read()).factClashes?.map((c) => c.map((f) => f.text).sort())).toEqual([["Works at B", "Works at C"]]);
  });

  it("test_r20_a_lesson_made_personal_does_not_come_back", async () => {
    const dir = await home();
    const store = localStore(dir);
    const lesson = fact("1", "LESSONTEXT", { kind: "lesson", home: "general" });
    const base = await store.write(contents({ "rules/a.md": "a" }, [lesson]), none);
    await store.write(contents({ "rules/a.md": "a" }, [{ ...lesson, home: "personal" }]), base);
    await store.write(contents({ "rules/a.md": "b" }, [lesson]), base);
    const got = await store.read();
    expect(got.facts.map((f) => [f.id, f.home])).toEqual([["1", "personal"]]);
    const version = await store.write(got, got.version);
    expect(await readFile(join(dir, "general/snapshots", `${version.general[0]}.json`), "utf8")).not.toContain("LESSONTEXT");
  });
});

describe("G3, G6, G10, G11, G14: writing and undo", () => {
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

describe("G4 and G12: matching facts", () => {
  it("test_r18_the_specs_examples", () => {
    const tabs = matchFacts([found("User prefers tabs.")], [fact("1", "I prefer tabs")]);
    expect([...tabs.pairs, ...tabs.same].map((x) => x.fact.id)).toEqual(["1"]);
    const work = matchFacts([found("Works at B")], [fact("1", "Works at A")]);
    expect(work.pairs.map((x) => [x.fact.text, x.found.text])).toEqual([["Works at A", "Works at B"]]);
    expect(matchFacts([found("I prefer short answers in English")], [fact("1", "User prefers short answers")]).pairs).toHaveLength(1);
    expect(matchFacts([found("Likes tea")], [fact("1", "Has a dog")]).fresh).toHaveLength(1);
  });

  it("test_r18_gone_only_when_every_place_was_read_and_none_has_it", () => {
    const both = fact("1", "In two files", { sources: [src("a.md#0"), src("b.md#0")] });
    const one = fact("2", "In a deleted file", { sources: [src("deleted.md#0")] });
    const read = (names: string[]) => (source: { ref: string }) => names.includes(source.ref.replace(/#.*/, ""));
    expect(matchFacts([], [both, one], read(["a.md", "deleted.md"])).gone.map((f) => f.id)).toEqual(["2"]);
    expect(matchFacts([], [both, one], read(["a.md", "b.md"])).gone.map((f) => f.id)).toEqual(["1"]);
    expect(matchFacts([], [both, one], read([])).gone).toEqual([]);
  });
});

describe("G5: more that can't be read is never removed", () => {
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

describe("G7, G8, G13: the store", () => {
  it("test_r20_saving_again_repairs_a_damaged_content_file", async () => {
    const dir = await home();
    const store = localStore(dir);
    const one = await store.write(contents({ "rules/a.md": "same words" }), none);
    const file = join(dir, "general/files", sha("same words"));
    await writeFile(file, "SAME WORDS");
    expect((await failure(() => store.read()))?.code).toBe("damaged");
    await store.write(contents({ "rules/a.md": "same words", "rules/b.md": "b" }), one);
    expect(text((await store.read()).setup.get("rules/a.md")?.bytes)).toBe("same words");
  });

  it("test_r16_one_changed_byte_in_a_snapshot_is_noticed", async () => {
    const dir = await home();
    const store = localStore(dir);
    await store.write(contents({}, [fact("1", "Likes banana")]), none);
    const [name = ""] = await readdir(join(dir, "personal/snapshots"));
    const file = join(dir, "personal/snapshots", name);
    const good = await readFile(file);
    const at = good.indexOf("banana");
    for (const byte of [0xff, "f".charCodeAt(0)]) {
      const bad = Buffer.from(good);
      bad[at] = byte;
      await writeFile(file, bad);
      expect((await failure(() => store.read()))?.code).toBe("damaged");
    }
  });

  it("test_r20_three_latest_snapshots_join_on_the_nearest_parent", async () => {
    const store = localStore(await home());
    const base = await store.write(contents({ "rules/a.md": "1", "rules/gone.md": "g" }), none);
    await store.write(contents({ "rules/a.md": "1", "rules/gone.md": "g", "rules/x.md": "x" }), base);
    const later = await store.write(contents({ "rules/a.md": "2" }), base);
    await store.write(contents({ "rules/a.md": "2", "rules/y.md": "y" }), later);
    await store.write(contents({ "rules/a.md": "3" }), later);
    const got = await store.read();
    expect(got.version.general).toHaveLength(3);
    expect([...got.setup].map(([k, e]) => [k, text(e.bytes)])).toEqual([["rules/a.md", "3"], ["rules/x.md", "x"], ["rules/y.md", "y"]]);
    expect(got.clashes).toEqual([]);
  });
});

describe("G9: the lock between processes", () => {
  it("test_r17_only_one_process_is_ever_inside", async () => {
    const gone = spawnSync(process.execPath, ["-e", "0"]).pid;
    for (let round = 0; round < 4; round++) {
      const dir = await home({ lock: JSON.stringify({ pid: gone, host: hostname(), since: "2026-12-22T00:00:00Z" }) });
      const log = join(await home(), "log");
      await writeFile(log, "");
      const begin = String(Date.now() + 700);
      await Promise.all(Array.from({ length: 6 }, () => new Promise((done) => spawn(process.execPath, [new URL("./take-lock.ts", import.meta.url).pathname, dir, log, begin]).on("exit", done))));
      const lines = (await readFile(log, "utf8")).trim().split("\n");
      expect(lines).toHaveLength(12);
      for (let i = 0; i < lines.length; i += 2) expect(lines[i]?.replace("in", "out")).toBe(lines[i + 1]);
      expect(await readdir(dir)).toEqual([]);
    }
  });

  it("test_r17_the_message_says_how_to_clear_it", async () => {
    const dir = await home();
    await mkdir(dir, { recursive: true });
    await fill(dir, { lock: JSON.stringify({ pid: process.pid, host: hostname(), since: "2026-12-22T00:00:00Z" }) });
    expect((await failure(() => withLock(dir, async () => 0)))?.message).toContain(join(dir, "lock"));
  });
});

describe("G15: more shapes of keys", () => {
  it.each([
    ["a user and password", { command: "curl", args: ["-u", "admin:hunter2x", "https://example.com"] }],
    ["a key as the user name", { command: "x", args: [`https://${"abcdef" + "123456789"}@example.com/x`] }],
    ["a connection line", { command: "x", args: ["Server=x;Password=hunter2"] }],
    ["a name with a colon", { command: "x", args: ["token:abc12"] }],
  ])("test_r4_%s_holds_the_server_back", async (_what, server) => {
    const setup = await collectClaudeCode(await home({ ".claude.json": JSON.stringify({ mcpServers: { risky: server } }) }));
    expect(setup.leftOut.map((l) => l.item)).toEqual(["server risky"]);
    expect(setup.files.size).toBe(0);
  });
});
