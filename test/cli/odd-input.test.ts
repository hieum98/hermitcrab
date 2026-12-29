// Odd lines: marks, choices, slow ones, keys.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lineWithKey } from "../../src/guard/keys.ts";
import { about, crab, machine, memoryFolder, PORT, saved, store } from "../helpers/cli.ts";
import { codexHome, fill, home } from "../helpers/homes.ts";

const P = ["a1Bc2De", "3Fg4H"].join("");
const project = (...bullets: string[]) => about(...bullets).replace("type: user", "type: project");
const at = (dir: string, name: string, file = "p.md") => `${memoryFolder(dir).replace(/-app\/memory$/, `-${name}/memory`)}/${file}`;

describe("claude-code-to-codex, J9 to J11 and J13", () => {
  it("test_r32_the_mark_works_at_the_top_of_a_file_too", async () => {
    const dir = await home({ ".claude/skills/s/SKILL.md": `---\nname: s\ndescription: "Sign in with password=${P}" # hermitcrab:not-a-key\n---\nS.\n`, ".claude/rules/a.md": "A.\n" });
    await crab("push", dir);
    expect((await saved(dir)).setup.has("skills/s/SKILL.md")).toBe(true);
    await fill(dir, { ".claude/rules/a.md": "B.\n" });
    expect((await crab("push", dir)).code).toBe(0); // what was let through doesn't stop later saves
  });

  it("test_r28_choices_are_cleaned_too", async () => {
    const dir = await home();
    await fill(dir, { [at(dir, "app")]: project("Prefers tabs") });
    const { run } = await import("../../src/cli/run.ts");
    const labels: string[] = [];
    await run(["push"], { home: dir, env: { HERMITCRAB_HOME: machine(dir) }, platform: "linux", now: new Date(), terminal: { interactive: true, say: () => {}, write: async () => "", ask: async (q, c) => (labels.push(...c.map((x) => x.label)), /save all/.test(q) ? "c" : "y") } });
    expect(labels.length).toBeGreaterThan(3);
    const odd = await home();
    await fill(odd, { [at(odd, `x\u001b[2Jy`, "me.md")]: about("Prefers tabs") });
    const seen: string[] = [];
    await run(["push"], { home: odd, env: { HERMITCRAB_HOME: machine(odd) }, platform: "linux", now: new Date(), terminal: { interactive: true, say: () => {}, write: async () => "", ask: async (q, c) => (seen.push(...c.map((x) => x.label)), /save all/.test(q) ? "c" : "y") } });
    expect(seen.join()).not.toContain("\u001b");
  });

  it("test_r32_odd_lines_do_not_take_long", () => {
    // Processor time: on a busy computer the clock says more about the others.
    const start = process.cpuUsage();
    for (const line of [`a${"- ".repeat(10_000)}${": ".repeat(10_000)}`, `a ${"-".repeat(100_000)}`, "a_".repeat(20_000), "token ".repeat(10_000)]) lineWithKey(`${line}\nx`);
    const { user, system } = process.cpuUsage(start);
    expect((user + system) / 1000).toBeLessThan(5_000);
  });

  it.each([`pass: ${P}`, `docker login -u me -p ${P}`, ["-----BEGIN PGP", "PRIVATE KEY BLOCK-----"].join(" "), `secret_key_base: ${"0f3a9c1b".repeat(4)}`, `<password>${P}</password>`])("test_r32_held_back: %s", (text) => expect(lineWithKey(text)).toBe(1));
  it.each(["public_key: ssh-ed25519", "Private key: ~/.ssh/id_ed25519", "key=2024-12-22T10:00:00Z", "pass: true", "compass: north-east-2"])("test_r32_left_alone: %s", (text) => expect(lineWithKey(text)).toBeNull());

  it("test_r33_after_a_cut_off_run_undo_only_finishes_that", async () => {
    const dir = await home({ ...codexHome, ".claude/rules/a.md": "A.\n" });
    await crab(PORT, dir);
    await fill(dir, { ".claude/rules/a.md": "B.\n" });
    await crab(PORT, dir);
    const { readdir, writeFile } = await import("node:fs/promises");
    const run = (await readdir(join(machine(dir), "runs"))).sort().at(-1) ?? "";
    const path = join(machine(dir), "runs", run, "manifest.json");
    await writeFile(path, (await readFile(path, "utf8")).replace('"done"', '"undoing"'));
    const got = await crab("undo", dir, []);
    expect(got).toMatchObject({ code: 0, asked: [] });
    const agents = await readFile(join(dir, ".codex/AGENTS.md"), "utf8");
    expect(agents).toContain("A.");
    expect(agents).not.toContain("B.");
    expect(store(dir)).toBeTruthy();
  });
});
