// What the commands say.
import { spawn } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { machine, PORT } from "../helpers/cli.ts";
import { home } from "../helpers/homes.ts";
import { press } from "../helpers/press.ts";
import { quick } from "../helpers/projects.ts";

describe("real-setup, What the commands say", () => {
  it("test_status_does_not_send_the_user_to_status", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Be brief.\n", ".claude/settings.json": JSON.stringify({ theme: "dark" }) });
    await press(`${PORT} --yes --no-ai`, dir, [], { env: quick(dir) });
    const { said } = await press("status", dir, [], { env: quick(dir) });
    expect(said).toMatch(/settings\.json: .*theme/);
    expect(said).not.toContain("see hermitcrab status");
    expect((await press("pull --to codex --dry-run --no-ai", dir, [], { env: quick(dir) })).said).toContain("see hermitcrab status");
  });

  it("test_output_that_is_cut_off_changes_nothing_about_a_run", async () => {
    const main = new URL("../../src/cli/main.ts", import.meta.url).pathname;
    const go = async (isCut: boolean) => {
      const dir = await home({ ".claude/CLAUDE.md": "Be brief.\n" });
      const child = spawn(process.execPath, [main, ...PORT.split(" "), "--yes", "--no-ai"], { env: { HOME: dir, ...quick(dir) }, stdio: ["ignore", "pipe", "pipe"] });
      if (isCut) child.stdout.destroy(); // like `| head`
      else child.stdout.resume();
      let errors = "";
      child.stderr.on("data", (data) => (errors += String(data)));
      const code = await new Promise((done) => child.once("close", done));
      return { code, errors, wrote: await readFile(join(dir, ".codex/AGENTS.md"), "utf8").catch(() => null) };
    };
    const whole = await go(false);
    expect(whole).toMatchObject({ errors: "", wrote: expect.stringContaining("Be brief.") });
    expect(await go(true)).toEqual(whole);
  });

  it("test_undo_names_the_day_as_the_user_knows_it", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Be brief.\n" });
    await press(`${PORT} --yes --no-ai`, dir, [], { env: quick(dir) });
    const [run = ""] = await readdir(join(machine(dir), "runs"));
    const file = join(machine(dir), "runs", run, "manifest.json");
    await writeFile(file, JSON.stringify({ ...(JSON.parse(await readFile(file, "utf8")) as object), time: "2026-12-29T01:40:00.000Z" }));
    const zone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      expect((await press("undo --dry-run", dir, [], { env: quick(dir) })).said).toContain("The last pull was on 2026-12-28.");
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
});
