import { spawnSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { machineFolder, readJson, withLock, writeJson } from "../../src/machine/folder.ts";
import { fill, home } from "../helpers/homes.ts";

const Shape = z.object({ store: z.string() });
const failure = async (fn: () => Promise<unknown>) => fn().then(() => null, (error: Error & { code?: string }) => error);

describe("claude-code-to-codex, R16: damaged files", () => {
  it.each([["half a file", '{"store": "lo'], ["the wrong shape", '{"store": 5}'], ["nothing in it", ""]])("test_r16_%s_is_named_and_left_alone", async (_what, content) => {
    const dir = await home({ "settings.json": content });
    const error = await failure(() => readJson(join(dir, "settings.json"), Shape));
    expect(error?.code).toBe("damaged");
    expect(error?.message).toContain("settings.json");
    expect(error?.message).toMatch(/nothing was changed/i);
    expect(await readFile(join(dir, "settings.json"), "utf8")).toBe(content);
  });

  it("test_r16_a_missing_file_is_not_damage", async () => {
    const dir = await home();
    expect(await readJson(join(dir, "settings.json"), Shape)).toBeNull();
    await writeJson(join(dir, "a/settings.json"), { store: "local" });
    expect(await readJson(join(dir, "a/settings.json"), Shape)).toEqual({ store: "local" });
    expect((await stat(join(dir, "a/settings.json"))).mode & 0o777).toBe(0o600);
    expect((await stat(join(dir, "a"))).mode & 0o777).toBe(0o700);
  });

  it("test_r16_the_folder_follows_each_systems_habit", () => {
    expect(machineFolder({}, "linux", "/home/me")).toBe("/home/me/.local/share/hermitcrab");
    expect(machineFolder({ XDG_DATA_HOME: "/data" }, "linux", "/home/me")).toBe("/data/hermitcrab");
    expect(machineFolder({}, "darwin", "/Users/me")).toBe("/Users/me/Library/Application Support/hermitcrab");
    expect(machineFolder({ LOCALAPPDATA: "C:\\Local" }, "win32", "C:\\me")).toMatch(/^C:\\Local.hermitcrab$/);
    expect(machineFolder({ HERMITCRAB_HOME: "/else" }, "linux", "/home/me")).toBe("/else");
  });
});

describe("claude-code-to-codex, R17: one run at a time", () => {
  it("test_r17_a_second_run_stops_and_says_so", async () => {
    const dir = await home();
    const got = await withLock(dir, async () => {
      const error = await failure(() => withLock(dir, async () => "never"));
      expect(error?.code).toBe("busy");
      return "first";
    });
    expect(got).toBe("first");
    expect(await withLock(dir, async () => "later")).toBe("later");
  });

  it("test_r17_the_lock_goes_when_a_run_fails", async () => {
    const dir = await home();
    expect((await failure(() => withLock(dir, async () => { throw new Error("oops"); })))?.message).toBe("oops");
    expect(await withLock(dir, async () => "after")).toBe("after");
  });

  it("test_r17_a_dead_runs_lock_is_taken_over", async () => {
    const gone = spawnSync(process.execPath, ["-e", "0"]).pid;
    const dir = await home({ lock: JSON.stringify({ pid: gone, host: hostname(), since: "2026-12-22T00:00:00Z" }) });
    expect(await withLock(dir, async () => "mine")).toBe("mine");
  });

  it("test_r17_a_lock_from_another_computer_stays", async () => {
    const dir = await home();
    await fill(dir, { lock: JSON.stringify({ pid: 1, host: "another-computer", since: "2026-12-22T00:00:00Z" }) });
    const error = await failure(() => withLock(dir, async () => "never"));
    expect(error?.code).toBe("busy");
    expect(error?.message).toContain("another-computer");
  });

  it("test_r17_only_one_of_many_gets_a_dead_runs_lock", async () => {
    const gone = spawnSync(process.execPath, ["-e", "0"]).pid;
    const dir = await home({ lock: JSON.stringify({ pid: gone, host: hostname(), since: "2026-12-22T00:00:00Z" }) });
    let inside = 0;
    let most = 0;
    await Promise.allSettled(Array.from({ length: 8 }, () => withLock(dir, async () => {
      most = Math.max(most, ++inside);
      await new Promise((done) => setTimeout(done, 20));
      inside--;
    })));
    expect(most).toBe(1);
  });
});
