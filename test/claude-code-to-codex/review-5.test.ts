// Tests for the flags of the fifth review (J1 to J13 in log.md), and random edits over many runs.
import * as fc from "fast-check";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { tidy } from "../../src/core/match.ts";
import type { Fact } from "../../src/core/types.ts";
import { lineWithKey } from "../../src/guard/keys.ts";
import { localStore } from "../../src/stores/local.ts";
import { about, crab, facts, machine, memoryFolder, PORT, saved, store, withMemory, YES, type Answers } from "./cli.ts";
import { codexHome, fill, home, KEY } from "./homes.ts";

const P = ["a1Bc2De", "3Fg4H"].join("");
const project = (...bullets: string[]) => about(...bullets).replace("type: user", "type: project");
const at = (dir: string, name: string, file = "p.md") => `${memoryFolder(dir).replace(/-app\/memory$/, `-${name}/memory`)}/${file}`;
const scopes = async (dir: string) => (await saved(dir)).facts.filter((f) => f.status === "active").map((f) => `${f.scope} | ${f.text}`).sort();
const servers = (list: object) => ({ ".claude.json": JSON.stringify({ mcpServers: list }) });
const quiet = async (dir: string) => expect((await crab("push", dir, [])).asked).toEqual([]);

describe("J1, J8: servers", () => {
  it("test_r27_a_broken_servers_file_removes_nothing", async () => {
    const dir = await home({ ...codexHome, ".claude/rules/a.md": "A.\n", ...servers({ gh: { command: "gh-mcp" } }) });
    await crab(PORT, dir);
    await fill(dir, { ".claude.json": '{"mcpServers": {' });
    const got = await crab(PORT, dir, []);
    expect(got.asked).toEqual([]);
    expect(got.said).not.toMatch(/Removed on this computer/);
    expect(await readFile(join(dir, ".codex/config.toml"), "utf8")).toContain("gh-mcp");
  });

  it("test_r20_two_computers_that_each_add_a_server_keep_both", async () => {
    const folder = localStore(await home());
    const setup = (...names: string[]) => ({ setup: new Map([["mcp.jsonc", { bytes: new TextEncoder().encode(`${JSON.stringify({ mcpServers: Object.fromEntries(names.map((n) => [n, { command: n }])) }, null, 2)}\n`), executable: false }]]), keys: [], facts: [] });
    const base = await folder.write(setup("base"), { general: [], personal: [] });
    await folder.write(setup("base", "one"), base);
    await folder.write(setup("base", "two"), base);
    const got = await folder.read();
    expect(got.clashes).toEqual([]);
    expect(Object.keys((JSON.parse(new TextDecoder().decode(got.setup.get("mcp.jsonc")?.bytes)) as { mcpServers: object }).mcpServers)).toEqual(["base", "one", "two"]);
  });
});

describe("J2 to J7 and J12: every line of memory keeps its own story", () => {
  it("test_r27_the_same_line_in_a_second_project_is_new_there", async () => {
    const dir = await home();
    await fill(dir, { [at(dir, "app")]: project("Uses pnpm") });
    await crab("push", dir);
    await fill(dir, { [at(dir, "beta")]: project("Uses pnpm") });
    await crab("push", dir, [[/New in memory/, "a"]]);
    expect(await scopes(dir)).toEqual(["project:app | Uses pnpm", "project:beta | Uses pnpm"]);
    await rm(join(dir, at(dir, "app")));
    const got = await crab("push", dir, [[/Removed/, "e"]]);
    expect(got.said).toContain("only in app");
    expect(await scopes(dir)).toEqual(["project:beta | Uses pnpm"]);
    await quiet(dir);
  });

  it("test_r27_a_project_line_that_becomes_a_preference_is_new", async () => {
    const dir = await home();
    await fill(dir, { [at(dir, "app")]: project("Prefers tabs") });
    await crab("push", dir);
    await fill(dir, { [at(dir, "app", "me.md")]: about("Prefers tabs") });
    await crab("push", dir, [[/New in memory/, "a"]]);
    expect(await scopes(dir)).toContain("all | Prefers tabs");
    await quiet(dir);
  });

  it("test_r27_back_to_the_earlier_text_and_no_question_after", async () => {
    const [a, b] = ["Works at Acme as a compiler engineer", "Works at Globex as a compiler engineer"];
    const dir = await withMemory({}, a);
    await crab("push", dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about(a, b) });
    await crab("push", dir, [[/What should stay/, "n"]]);
    await quiet(dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about(a) });
    await crab("push", dir);
    expect(await facts(dir)).toEqual([a]);
    await quiet(dir);
  });

  it("test_r27_a_replaced_text_stays_away_when_the_new_one_is_edited", async () => {
    const a = "Works at Acme as a compiler engineer";
    const dir = await withMemory({}, a);
    await crab("push", dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about(a, "Works at Globex as a compiler engineer") });
    await crab("push", dir, [[/What should stay/, "n"]]);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about(a, "Works at Globex as a senior compiler engineer") });
    const got = await crab("push", dir);
    expect(got.asked).toEqual([expect.stringMatching(/Changed in memory/)]);
    expect(await facts(dir)).toEqual(["Works at Globex as a senior compiler engineer"]);
    await quiet(dir);
  });

  it("test_r27_replacing_in_one_project_leaves_the_other_alone", async () => {
    const dir = await home();
    const [pnpm, yarn] = ["Uses pnpm for all installs here", "Uses yarn for all installs here"];
    await fill(dir, { [at(dir, "app")]: project(pnpm), [at(dir, "beta")]: project(pnpm) });
    await crab("push", dir);
    await fill(dir, { [at(dir, "beta")]: project(pnpm, yarn) });
    await crab("push", dir, [[/What should stay/, "n"]]);
    expect(await scopes(dir)).toEqual([`project:app | ${pnpm}`, `project:beta | ${yarn}`]);
    await quiet(dir);
  });

  it("test_r27_a_question_about_a_fact_that_was_just_changed_shows_the_new_text", async () => {
    const dir = await withMemory({}, "Prefers tabs over spaces in code");
    await crab("push", dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs over spaces in all code", "Prefers tabs over spaces in Go code") });
    const got = await crab("push", dir, [[/save all/, "a"], [/What should stay/, "b"]]);
    if (got.asked.some((q) => /What should stay/.test(q))) expect(got.said).toMatch(/Saved already: "Prefers tabs over spaces in all code"/);
    expect(await facts(dir)).toEqual(["Prefers tabs over spaces in Go code", "Prefers tabs over spaces in all code"].sort());
    await quiet(dir);
  });

  it("test_r27_two_questions_about_one_fact", async () => {
    const saidFirst = "Prefers short answers with an example at the end";
    const [x, y] = ["Prefers short answers with one example at the end", "Prefers short answers with an example at the start"];
    const dir = await withMemory({}, saidFirst);
    await crab("push", dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about(saidFirst, x, y) });
    let n = 0;
    const answers: Answers = [[{ test: () => n++ === 0 } as unknown as RegExp, "n"], [/What should stay/, "o"]];
    await crab("push", dir, answers);
    expect(await facts(dir)).toEqual([x]); // the first answer replaced the saved one, the second kept that
    await quiet(dir);
  });

  it("test_r32_a_held_back_line_that_moved_is_not_removed", async () => {
    const dir = await withMemory({}, "The build runs on Fridays", "Has a dog");
    await crab("push", dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Has a dog", `The build runs on Fridays with ${KEY}`) });
    await quiet(dir);
    expect(await facts(dir)).toHaveLength(2);
  });

  it("test_d7_for_every_project_twice_is_one_fact", async () => {
    const dir = await home();
    await fill(dir, { [at(dir, "app")]: project("Uses pnpm"), [at(dir, "beta")]: project("Uses pnpm") });
    await crab("push", dir, [[/save all/, "c"], [/./, "w"]]);
    expect(await scopes(dir)).toEqual(["all | Uses pnpm"]);
    await quiet(dir);
  });

  it("test_r30_property_random_edits_over_many_runs", async () => {
    const word = fc.constantFrom("tabs", "spaces", "tea", "Go", "Rust", "pnpm", "yarn", "short names", "a dog", "Oslo");
    const line = fc.oneof(fc.tuple(word, word, word).map(([a, b, c]) => `Prefers ${a} over ${b} with ${c} at work`), fc.tuple(word, fc.nat(5)).map(([a, i]) => `Uses ${a} for part ${i}`));
    const step = fc.record({
      op: fc.constantFrom("add", "add", "edit", "edit", "remove", "move", "rename", "reverse", "copy"),
      file: fc.nat(2), to: fc.nat(2), at: fc.nat(5), line,
      policy: fc.constantFrom("keep", "mirror", "mixed"), keys: fc.array(fc.nat(9), { minLength: 12, maxLength: 12 }),
    });
    await fc.assert(fc.asyncProperty(fc.array(step, { minLength: 4, maxLength: 7 }), async (steps) => {
      const dir = await home();
      const files = [{ name: at(dir, "app", "me.md"), user: true, lines: ["Prefers tabs over spaces with tea at work"] }, { name: at(dir, "app"), user: false, lines: ["Uses pnpm for part 1"] }, { name: at(dir, "beta"), user: false, lines: ["Uses pnpm for part 1"] }];
      const refused = new Set<string>(); // texts the user said no to, or replaced
      for (const [i, s] of steps.entries()) {
        const [f, g] = [files[s.file], files[s.to]] as [(typeof files)[0], (typeof files)[0]];
        const n = f.lines.length ? s.at % f.lines.length : 0;
        if (s.op === "add") f.lines.splice(n, 0, s.line);
        if (s.op === "edit" && f.lines.length) f.lines[n] = s.line;
        if (s.op === "remove") f.lines.splice(n, 1);
        if (s.op === "move") g.lines.push(...f.lines.splice(n, 1));
        if (s.op === "copy" && f.lines[n]) g.lines.push(f.lines[n]);
        if (s.op === "rename") f.name = f.name.replace(/[^/]+$/, `n${i}.md`);
        if (s.op === "reverse") f.lines.reverse();
        await rm(join(dir, ".claude"), { recursive: true, force: true });
        for (const file of files) await fill(dir, { [file.name]: (file.user ? about : project)(...file.lines) });

        const before = await scopes(dir);
        let k = 0;
        const mixed: Answers = [[/save all/, "c"], [/Removed/, "c"], [/^Save/, ["y", "s", "r"][(s.keys[k++] ?? 0) % 3] ?? "y"], [/What should stay/, ["b", "n", "o", "s"][(s.keys[k++] ?? 0) % 4] ?? "b"], [/./, ["k", "e", "s"][(s.keys[k++] ?? 0) % 3] ?? "k"]];
        const answers = s.policy === "keep" ? YES : s.policy === "mirror" ? ([[/Removed/, "e"], ...YES] as Answers) : mixed.map(([p, key]): [RegExp, string] => [p, key]);
        // Facts in "changed" can't be rejected, so that answer becomes "skip" there.
        let used = answers;
        let got = await crab("push", dir, used);
        if (got.code === 1) {
          used = answers.map(([p, key]): [RegExp, string] => [p, key === "r" ? "s" : key]);
          got = await crab("push", dir, used);
        }
        expect(got.code).toBe(0);
        const now = await saved(dir);
        for (const fact of now.facts) if (fact.status !== "active") refused.add(tidy(fact.text));

        const after = await scopes(dir);
        expect(new Set(after.map(tidy)).size).toBe(after.length); // no silent copies
        for (const fact of before) if (!after.includes(fact)) expect(got.said).toContain(fact.split(" | ")[1]); // nothing goes without a word
        const { found } = await collectMemory(dir, "2026-12-22");
        const active = now.facts.filter((x: Fact) => x.status === "active");
        if (s.policy !== "mixed") for (const item of found) if (!refused.has(tidy(item.text))) expect(active.map((x) => tidy(x.text))).toContain(tidy(item.text));
        // Nothing changed since, so there's nothing to ask, unless the user put it off.
        const skipped = used.some(([, key]) => key === "s") && s.policy === "mixed";
        if (!skipped) expect((await crab("push", dir, [])).asked).toEqual([]);
        for (const item of got.said.match(/^- .*/gm) ?? []) expect(item).toMatch(/:/);
      }
    }), { seed: 55, numRuns: 120 });
  }, 120_000);
});

describe("J9 to J11 and J13", () => {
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
