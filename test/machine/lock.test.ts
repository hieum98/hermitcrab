// The lock between processes.
import { spawn, spawnSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withLock } from "../../src/machine/folder.ts";
import { fill, home } from "../helpers/homes.ts";

const failure = async (fn: () => Promise<unknown>) => fn().then(() => null, (error: Error & { code?: string }) => error);

describe("claude-code-to-codex, G9: the lock between processes", () => {
  it("test_r17_only_one_process_is_ever_inside", async () => {
    const gone = spawnSync(process.execPath, ["-e", "0"]).pid;
    for (let round = 0; round < 4; round++) {
      const dir = await home({ lock: JSON.stringify({ pid: gone, host: hostname(), since: "2026-12-22T00:00:00Z" }) });
      const log = join(await home(), "log");
      await writeFile(log, "");
      const begin = String(Date.now() + 700);
      await Promise.all(Array.from({ length: 6 }, () => new Promise((done) => spawn(process.execPath, [new URL("../helpers/take-lock.ts", import.meta.url).pathname, dir, log, begin]).on("exit", done))));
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
