// Every line of memory keeps its own story over many runs.
import * as fc from "fast-check";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { tidy } from "../../src/core/match.ts";
import type { Fact } from "../../src/core/types.ts";
import { about, type Answers, crab, facts, memoryFolder, saved, withMemory, YES } from "../helpers/cli.ts";
import { fill, home, KEY } from "../helpers/homes.ts";

const project = (...bullets: string[]) => about(...bullets).replace("type: user", "type: project");
const at = (dir: string, name: string, file = "p.md") => `${memoryFolder(dir).replace(/-app\/memory$/, `-${name}/memory`)}/${file}`;
const scopes = async (dir: string) => (await saved(dir)).facts.filter((f) => f.status === "active").map((f) => `${f.scope} | ${f.text}`).sort();
const quiet = async (dir: string) => expect((await crab("push", dir, [])).asked).toEqual([]);

describe("claude-code-to-codex, J2 to J7 and J12: every line of memory keeps its own story", () => {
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
