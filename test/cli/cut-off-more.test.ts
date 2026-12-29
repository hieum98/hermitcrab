import { execFile } from "node:child_process";
import { cp, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { crab, machine, PORT, PULL, withMemory } from "../helpers/cli.ts";
import { codexHome, fill, home, ordinary, snapshot } from "../helpers/homes.ts";

const script = new URL("../helpers/cut-off.ts", import.meta.url).pathname;
const cut = (dir: string, at: number, command: string) =>
  promisify(execFile)(process.execPath, [script, dir, machine(dir), String(at), command], { env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: dir } }).then(({ stdout }) => stdout.trim(), (e: { signal?: string; stderr?: string }) => e.signal ?? e.stderr ?? "failed");
const outside = async (dir: string) => Object.fromEntries(Object.entries(await snapshot(dir)).filter(([path]) => !path.startsWith(".hermitcrab-machine")));
const copyOf = async (dir: string) => {
  const to = await home();
  await cp(dir, to, { recursive: true, verbatimSymlinks: true });
  // Runs remember which home they belong to.
  const runs = join(machine(to), "runs");
  for (const id of await readdir(runs).catch(() => [])) {
    const path = join(runs, id, "manifest.json");
    await writeFile(path, (await readFile(path, "utf8")).replaceAll(dir, to));
  }
  return to;
};

it("test_r33_an_undo_cut_off_at_any_write_is_finished_by_the_next_run", async () => {
  const start = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
  await crab(PORT, start);
  await fill(start, { ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: Review a diff\n---\nNew.\n", ".claude/rules/more.md": "More.\n", ".claude/agents/second.md": "---\nname: second\ndescription: S\n---\nS.\n" });
  const middle = await outside(start);
  await crab(PORT, start);
  const after = await outside(start);
  const whole = await copyOf(start);
  const writes = Number((await cut(whole, -1, "undo")).split(" ").at(-1));
  expect(writes).toBeGreaterThan(8);
  expect(await outside(whole)).toEqual(middle);
  const wrong: string[] = [];
  const queue = Array.from({ length: writes }, (_, i) => i);
  const worker = async () => {
    for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
      const dir = await copyOf(start);
      if ((await cut(dir, at, "undo")) !== "SIGKILL") wrong.push(`${at}: not cut`);
      const got = await crab(PULL, dir, [[/Write/, "n"]]);
      const now = JSON.stringify(await outside(dir));
      // Not begun, or finished. Never in between, and never said to be the user's own edit.
      if (now !== JSON.stringify(middle) && now !== JSON.stringify(after)) wrong.push(`${at}: in between`);
      if (/You edited/.test(got.said)) wrong.push(`${at}: blamed on the user`);
      if (now === JSON.stringify(middle) && !/Write|cut off/.test(got.said)) wrong.push(`${at}: said nothing`);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  expect(wrong).toEqual([]);
}, 300_000);

it("test_r33_a_push_cut_off_at_any_write_loses_no_fact", async () => {
  const start = await withMemory({ ...ordinary }, "Prefers tabs", "Has a dog");
  const writes = Number((await cut(await copyOf(start), -1, "push")).split(" ").at(-1));
  const wrong: string[] = [];
  const queue = Array.from({ length: writes }, (_, i) => i);
  const worker = async () => {
    for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
      const dir = await copyOf(start);
      await cut(dir, at, "push");
      await crab("push", dir);
      const { localStore } = await import("../../src/stores/local.ts");
      const got = await localStore(join(machine(dir), "store")).read();
      if (got.facts.length !== 2 || got.setup.size !== 7 || got.clashes.length > 0) wrong.push(`${at}: ${got.facts.length} facts, ${got.setup.size} files`);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  expect(wrong).toEqual([]);
}, 300_000);
