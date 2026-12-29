import { execFile, spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { crab, machine, PORT, PULL, withMemory } from "../helpers/cli.ts";
import { codexHome, home, KEY, ordinary, snapshot } from "../helpers/homes.ts";

const main = new URL("../../src/cli/main.ts", import.meta.url).pathname;
const env = (dir: string) => ({ PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: dir, HERMITCRAB_HOME: machine(dir), TERM: "dumb" });

/** Runs the program as a process of its own, with nobody at the keyboard. */
const alone = (dir: string, command: string) =>
  promisify(execFile)(process.execPath, [main, ...command.split(" ")], { env: env(dir), cwd: dir }).then(({ stdout, stderr }) => ({ code: 0, out: stdout + stderr }), (e: { code: number; stdout: string; stderr: string }) => ({ code: e.code, out: e.stdout + e.stderr }));

/** Runs it in a real terminal, and presses a key each time it asks something. */
const inTerminal = (dir: string, command: string, keys: string[]) =>
  new Promise<{ code: number | null; out: string }>((resolve) => {
    const child = spawn("script", ["-qefc", `exec "${process.execPath}" "${main}" ${command}`, "/dev/null"], { env: env(dir), cwd: dir });
    let out = "";
    let answered = 0;
    child.stdout.on("data", (data: Buffer) => {
      out += data.toString();
      while ((out.match(/^> /gm) ?? []).length > answered) child.stdin.write(`${keys[answered++] ?? "\u0003"}\n`);
    });
    child.on("close", (code) => resolve({ code, out }));
  });

describe("claude-code-to-codex, R31: exit codes, dry runs, no terminal", () => {
  it("test_r31_dry_run_writes_nothing_and_says_so_with_2", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
    const before = await snapshot(dir);
    for (const command of ["push", PORT]) {
      const got = await crab(`${command} --dry-run`, dir, []);
      expect([command, got.code, got.asked]).toEqual([command, 2, []]);
      expect(got.said).toContain("rule git");
      expect(got.said).toContain("Prefers tabs");
    }
    expect(await snapshot(dir)).toEqual(before);
    await crab("push", dir);
    const pushed = await snapshot(dir);
    const got = await crab(`${PULL} --dry-run`, dir, []);
    expect(got.code).toBe(2);
    expect(got.said).toContain("~/.codex/AGENTS.md");
    expect(await snapshot(dir)).toEqual(pushed);
    await crab(PULL, dir);
    for (const command of ["push", PULL, PORT]) expect((await crab(`${command} --dry-run`, dir, [])).code).toBe(0);
    const before3 = await snapshot(dir);
    expect(await crab("undo --dry-run", dir, [])).toMatchObject({ code: 2, asked: [] });
    expect(await snapshot(dir)).toEqual(before3);
  });

  it("test_r31_a_dry_port_shows_what_codex_would_get", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
    const got = await crab(`${PORT} --dry-run`, dir, []);
    for (const shown of ["~/.codex/AGENTS.md", "~/.agents/skills/review/SKILL.md", "npx -y files-mcp"]) expect(got.said).toContain(shown);
  });

  it("test_r31_without_a_terminal_it_only_reports", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs");
    const before = await snapshot(dir);
    for (const command of ["push", PORT]) expect((await crab(command, dir, [], { interactive: false })).code).toBe(2);
    const got = await alone(dir, PORT);
    expect(got.code).toBe(2);
    expect(got.out).toContain("rule git");
    expect(await snapshot(dir)).toEqual(before);
  });

  it("test_r31_in_a_real_terminal_it_asks", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs");
    const got = await inTerminal(dir, PORT, ["c", "a", "what?", "a", "y"]); // the third answer makes no sense, so it asks again
    expect(got.out).toContain("[a]");
    expect(got.code).toBe(0);
    expect(await readFile(join(dir, ".codex/AGENTS.md"), "utf8")).toContain("- Prefers tabs");
  });

  it("test_r31_stopping_halfway_saves_nothing", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs");
    const before = await snapshot(dir);
    const got = await inTerminal(dir, "push", ["a", "\u0003"]);
    expect(got.code).toBe(2);
    expect(got.out).toMatch(/nothing was saved/i);
    expect(await snapshot(dir)).toEqual(before);
  });

  it("test_r31_errors_give_1_and_change_nothing", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs");
    await crab(PORT, dir);
    const path = join(machine(dir), "state.json");
    await writeFile(path, (await readFile(path, "utf8")).slice(0, 40));
    const before = await snapshot(dir);
    const got = await crab("push", dir, []);
    expect(got.code).toBe(1);
    expect(got.said).toContain("state.json");
    expect(got.said).toMatch(/nothing was changed/i);
    expect(await snapshot(dir)).toEqual(before);
  });

  it("test_r31_a_key_in_a_name_stops_the_save_with_3", async () => {
    const dir = await home({ ".claude/rules/a.md": "Rule a.\n", [`.claude/rules/${KEY}.md`]: "Rule b.\n" });
    const before = await snapshot(dir);
    const got = await crab("push", dir);
    expect(got.code).toBe(3);
    expect(got.said).toMatch(/looks like (it holds )?a key/);
    expect(got.said).toMatch(/nothing was saved/i);
    expect(got.said).not.toContain(KEY);
    expect(await snapshot(dir)).toEqual(before);
  });

  it("test_r31_folders_that_stand_elsewhere_stop_the_run", async () => {
    const dir = await home(ordinary);
    for (const name of ["CLAUDE_CONFIG_DIR", "CODEX_HOME"]) {
      const got = await crab(PORT, dir, [], { env: { [name]: "/somewhere/else" } });
      expect(got.code).toBe(1);
      expect(got.said).toContain(name);
    }
    const usual = { CLAUDE_CONFIG_DIR: join(dir, ".claude"), CODEX_HOME: join(dir, ".codex") };
    expect((await crab("push", dir, undefined, { env: usual })).code).toBe(0);
  });
});
