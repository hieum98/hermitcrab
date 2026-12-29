// What's said after a run was cut off.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crab, machine, PORT, PULL } from "../helpers/cli.ts";
import { codexHome, home, ordinary } from "../helpers/homes.ts";

describe("claude-code-to-codex, I7 and I11: a run that was cut off", () => {
  const manifestOf = async (dir: string) => {
    const { readdir } = await import("node:fs/promises");
    const run = (await readdir(join(machine(dir), "runs"))).sort().at(-1) ?? "";
    return join(machine(dir), "runs", run, "manifest.json");
  };

  it("test_r33_a_file_changed_after_the_cut_is_named", async () => {
    const dir = await home({ ...ordinary, ...codexHome });
    await crab(PORT, dir);
    const path = await manifestOf(dir);
    await writeFile(path, (await readFile(path, "utf8")).replace('"done"', '"applying"')); // as if cut off right at the end
    await writeFile(join(dir, ".codex/AGENTS.md"), `${await readFile(join(dir, ".codex/AGENTS.md"), "utf8")}One more line of mine.\n`);
    const got = await crab(PULL, dir, [[/Write/, "n"]]);
    expect(got.said).toMatch(/cut off/);
    expect(got.said).toMatch(/changed since[\s\S]*~\/\.codex\/AGENTS\.md/);
  });
});
