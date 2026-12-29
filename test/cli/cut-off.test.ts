import { execFile } from "node:child_process";
import { cp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { about, crab, machine, memoryFolder, PORT, saved, withMemory, YES, type Answers } from "../helpers/cli.ts";
import { codexHome, fill, home, ordinary, snapshot, text } from "../helpers/homes.ts";

const script = new URL("../helpers/cut-off.ts", import.meta.url).pathname;
const cut = (dir: string, at: number, command = PORT) =>
  promisify(execFile)(process.execPath, [script, dir, machine(dir), String(at), command], { env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: dir } }).then(({ stdout }) => stdout.trim(), (e: { signal?: string; stderr?: string }) => e.signal ?? e.stderr ?? "failed");

const outside = async (dir: string) => Object.fromEntries(Object.entries(await snapshot(dir)).filter(([path]) => !path.startsWith(".hermitcrab-machine")));
/** What the store holds, without ids, which differ from run to run. */
const held = async (dir: string) => {
  const { setup, facts, clashes } = await saved(dir);
  return { setup: [...setup].map(([path, e]) => [path, text(e.bytes), e.executable]), facts: facts.map((f) => [f.text, f.status, f.sources.length]).sort(), clashes };
};
const ANSWERS: Answers = [[/Removed on this computer/, "e"], ...YES];

describe("claude-code-to-codex, R33: a run that's cut off", () => {
  it("test_r33_at_any_write_nothing_is_lost_and_the_next_run_finishes", async () => {
    // Set up once: a first port, then an edit, a new rule, a removed skill and a new fact.
    const start = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs", "Works on compilers");
    await crab(PORT, start);
    const later = async (dir: string) => {
      await rm(join(dir, ".claude/skills/review"), { recursive: true });
      await fill(dir, { ".claude/rules/git.md": "Prefer tiny commits.\n", ".claude/rules/new.md": "New.\n", [`${memoryFolder(start)}/me.md`]: about("Prefers tabs", "Works on compilers", "Has a dog") });
    };
    const copy = async () => {
      const dir = await home();
      await cp(start, dir, { recursive: true, verbatimSymlinks: true });
      await later(dir);
      return dir;
    };
    const whole = await copy();
    const done = await cut(whole, -1);
    expect(done).toMatch(/^finished 0 after \d+$/);
    const [wanted, wantedStore] = [await outside(whole), await held(whole)];
    const writes = Number(done.split(" ").at(-1));
    expect(writes).toBeGreaterThan(20);

    const queue = Array.from({ length: writes }, (_, i) => i);
    const wrong: string[] = [];
    const worker = async () => {
      for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
        const dir = await copy();
        const how = await cut(dir, at);
        if (how !== "SIGKILL") wrong.push(`${at}: ${how}`);
        // Nothing of the user's own is lost at that moment.
        const now = await outside(dir);
        for (const path of [".codex/config.toml", ".codex/AGENTS.md", ".agents/skills/mine/SKILL.md"]) if (!now[path]) wrong.push(`${at}: ${path} is gone`);
        const next = await crab(PORT, dir, ANSWERS);
        if (next.code !== 0) wrong.push(`${at}: the next run gave ${next.code}: ${next.said}`);
        try {
          expect(await outside(dir)).toEqual(wanted);
          expect(await held(dir)).toEqual(wantedStore);
          expect((await crab(PORT, dir, [])).asked).toEqual([]);
          expect((await readdir(machine(dir))).sort()).toEqual((await readdir(machine(whole))).sort());
        } catch (error) {
          wrong.push(`${at}: ${error instanceof Error ? error.message : ""}`);
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    expect(wrong).toEqual([]);
  }, 600_000);

  it("test_r33_a_dry_run_names_a_cut_off_run_and_leaves_it", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
    await crab("push", dir);
    const all = Number((await cut(await copyOf(dir), -1, "pull --to codex")).split(" ").at(-1));
    await cut(dir, all - 6, "pull --to codex");
    const before = await snapshot(dir);
    const got = await crab("pull --to codex --dry-run", dir, []);
    expect(got.code).toBe(2);
    expect(got.said).toMatch(/cut off/);
    expect(await snapshot(dir)).toEqual(before);
    const undone = await crab("pull --to codex", dir, [[/Write these/, "n"]]);
    expect(undone.said).toMatch(/cut off/);
    expect(await outside(dir)).toEqual(await outside(await withSame(dir)));
  });
});

async function copyOf(dir: string): Promise<string> {
  const to = await home();
  await cp(dir, to, { recursive: true, verbatimSymlinks: true });
  return to;
}
/** The home as it was before anything was written to Codex. */
async function withSame(dir: string): Promise<string> {
  const to = await home({ ...ordinary, ...codexHome });
  await cp(join(dir, ".claude/projects"), join(to, ".claude/projects"), { recursive: true });
  return to;
}
