// Small things found while the repository was made ready for others, and the sentence added to R14.
import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { machine, PORT } from "../claude-code-to-codex/cli.ts";
import { fill, home } from "../claude-code-to-codex/homes.ts";
import { press } from "../self-check/press.ts";
import { quick } from "./setup.ts";

const skill = (name: string) => `---\nname: ${name}\ndescription: d\n---\nDo it.\n`;

describe("R14: a plugin's skills that skillOverrides switches off", () => {
  it("test_r14_a_plugins_skills_are_listed_even_when_switched_off", async () => {
    const dir = await home({ ".claude/settings.json": JSON.stringify({ enabledPlugins: { "desk@shop": true }, skillOverrides: { "desk:cite": "off", cite: "off" } }) });
    const at = ".claude/plugins/cache/shop/desk/1.0.0";
    await mkdir(join(dir, at), { recursive: true });
    await fill(dir, { [`${at}/skills/cite/SKILL.md`]: skill("cite"), ".claude/plugins/installed_plugins.json": JSON.stringify({ version: 2, plugins: { "desk@shop": [{ installPath: join(dir, at) }] } }) });
    expect((await collectClaudeCode(dir)).leftOut.find(({ item }) => item === "plugin desk")?.reason).toMatch(/skills cite\./);
  });
});

describe("What the commands say", () => {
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
