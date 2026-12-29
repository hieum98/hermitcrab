// Tests for what the fresh review of milestone 3 found. Named by requirement and flag.
import * as fc from "fast-check";
import { cp, mkdir, readFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { BLOCK_LIMIT, writeAbout } from "../../src/connectors/codex/about.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { matchFacts } from "../../src/core/match.ts";
import type { Fact, Plan, Setup } from "../../src/core/types.ts";
import { localStore } from "../../src/stores/local.ts";
import { applyPlan, fill, home, text, type Tree } from "./homes.ts";

const today = "2026-12-22";
const src = { ai: "claude-code", ref: "a#0", date: today };
const fact = (id: string, t: string, more: Partial<Fact> = {}): Fact => ({ id, text: t, kind: "preference", scope: "all", home: "personal", status: "active", sources: [src], approved: today, updated: today, replaces: [], ...more });
const instruction = fact("1", "PERSONALTEXT one", { kind: "instruction" });
const person = fact("2", "PERSONALTEXT two", { kind: "person" });
const nothing: Setup = { files: new Map(), keys: [], leftOut: [] };
const everything = (p: Plan) => p.changes.map((c) => text(c.after)).join("\n");
const allText = (setup: Setup) => [...setup.files].map(([k, f]) => k + text(f.bytes)).join("\n");
const skill = (name: string) => `---\nname: ${name}\ndescription: d\n---\nBody of ${name}.\n`;
const slug = (dir: string, project: string) => `${dir}/${project}`.replace(/[^A-Za-z0-9]/g, "-");
const memoryHome = async (files: Tree, project = "app") => {
  const dir = await home();
  await fill(dir, Object.fromEntries(Object.entries(files).map(([name, content]) => [`.claude/projects/${slug(dir, project)}/memory/${name}`, content])));
  return dir;
};
const facts = async (files: Tree) => (await collectMemory(await memoryHome(files), today)).found;

describe("H1: Claude's folders linked to what Hermitcrab wrote", () => {
  it("test_r9_the_only_copy_is_never_removed", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "My rules.\n", ".claude/rules/git.md": "Small commits.\n", ".claude/skills/a/SKILL.md": skill("a"), ".claude/commands/fix.md": "Fix it.\n" });
    const written = await applyPlan(await planCodex(await collectClaudeCode(dir), dir, {}, [instruction, person]), dir);
    await rm(join(dir, ".claude"), { recursive: true });
    await mkdir(join(dir, ".claude"));
    await symlink(join(dir, ".agents/skills"), join(dir, ".claude/skills"));
    await symlink(join(dir, ".codex/AGENTS.md"), join(dir, ".claude/CLAUDE.md"));
    const setup = await collectClaudeCode(dir, written);
    expect(allText(setup)).not.toContain("PERSONALTEXT");
    const p = await planCodex(setup, dir, written, [instruction, person]);
    expect(p.changes).toEqual([]);
    expect(p.leftOut.some((l) => /CLAUDE\.md|AGENTS\.md/.test(l.item))).toBe(true);
  });

  it("test_r26_pulling_in_agents_md_still_lets_edits_through", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Own text.\n@~/.codex/AGENTS.md\n", ".codex/AGENTS.md": "Codex text.\n" });
    const written = await applyPlan(await planCodex(await collectClaudeCode(dir), dir), dir);
    await fill(dir, { ".claude/CLAUDE.md": "Own text.\nMore text.\n@~/.codex/AGENTS.md\n" });
    expect(everything(await planCodex(await collectClaudeCode(dir, written), dir, written))).toContain("More text.");
  });
});

describe("H2: more routes back into the setup", () => {
  const pulled = async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Own.\n" });
    const written = await applyPlan(await planCodex(await collectClaudeCode(dir), dir, {}, [instruction, person]), dir);
    expect(await readFile(join(dir, ".agents/skills/about-me/people.md"), "utf8")).toContain("PERSONALTEXT");
    return { dir, written };
  };
  it.each([["with the list of written files", true], ["without it", false]])("test_r26_an_about_file_pulled_in_or_linked_%s", async (_how, keep) => {
    const { dir, written } = await pulled();
    await fill(dir, { ".claude/CLAUDE.md": "Own.\n@~/.agents/skills/about-me/people.md\n" });
    await mkdir(join(dir, ".claude/rules"));
    await symlink(join(dir, ".agents/skills/about-me/people.md"), join(dir, ".claude/rules/people.md"));
    const setup = await collectClaudeCode(dir, keep ? written : {});
    expect(allText(setup)).toContain("Own.");
    expect(allText(setup)).not.toContain("PERSONALTEXT");
  });

  it("test_r26_a_block_without_its_end_mark", async () => {
    const { dir, written } = await pulled();
    const file = join(dir, ".codex/AGENTS.md");
    await fill(dir, { ".codex/AGENTS.md": (await readFile(file, "utf8")).replace(/^<!-- hermitcrab:about:end.*$\n/m, ""), ".claude/CLAUDE.md": "Own.\n@~/.codex/AGENTS.md\n" });
    const setup = await collectClaudeCode(dir, written);
    expect(allText(setup)).not.toContain("PERSONALTEXT");
    const p = await planCodex(setup, dir, written, [instruction, person]);
    expect(p.changes.filter((c) => c.path === ".codex/AGENTS.md")).toEqual([]);
    expect(p.leftOut.some((l) => l.item.includes("AGENTS.md"))).toBe(true);
  });

  it("test_r26_a_command_or_skill_linked_to_an_edited_agents_file", async () => {
    const { dir, written } = await pulled();
    await fill(dir, { ".codex/AGENTS.md": `${await readFile(join(dir, ".codex/AGENTS.md"), "utf8")}Edited.\n`, ".claude/skills/s/SKILL.md": skill("s") });
    await mkdir(join(dir, ".claude/commands"));
    await symlink(join(dir, ".codex/AGENTS.md"), join(dir, ".claude/commands/c.md"));
    await cp(join(dir, ".codex/AGENTS.md"), join(dir, ".claude/skills/s/notes.md"));
    const setup = await collectClaudeCode(dir, written);
    expect(allText(setup)).toContain("Edited.");
    expect(allText(setup)).not.toContain("PERSONALTEXT");
  });
});

describe("H3: every fact has a place, or it's said", () => {
  const list = [instruction, person];
  it("test_r24_agents_md_linked_to_claude_md", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Own.\n", ".codex/x": "" });
    await symlink(join(dir, ".claude/CLAUDE.md"), join(dir, ".codex/AGENTS.md"));
    const p = await planCodex(nothing, dir, {}, list);
    expect(p.changes.some((c) => c.path === ".codex/AGENTS.md")).toBe(false);
    for (const f of list) expect(everything(p)).toContain(`- ${f.text}\n`);
  });

  it("test_r24_skills_linked_to_claude_codes", async () => {
    const dir = await home({ ".claude/skills/a/SKILL.md": skill("a"), ".agents/x": "" });
    await symlink(join(dir, ".claude/skills"), join(dir, ".agents/skills"));
    const p = await planCodex(nothing, dir, {}, list);
    expect(p.changes.map((c) => c.path)).toEqual([".codex/AGENTS.md"]);
    expect(everything(p)).toContain("- PERSONALTEXT one\n");
    expect(everything(p)).not.toContain("about-me");
    expect(p.leftOut.some((l) => l.item === "1 fact about you")).toBe(true);
  });

  it("test_r24_a_folder_of_that_name_without_a_main_file", async () => {
    const p = await planCodex(nothing, await home({ ".agents/skills/about-me/mine.txt": "x" }), {}, list);
    expect(everything(p)).toContain("- PERSONALTEXT two\n");
    expect(p.changes.some((c) => c.path.startsWith(".agents/skills/about-me/"))).toBe(false);
  });
});

describe("H4: a list keeps its meaning", () => {
  it("test_r23_the_heading_goes_with_the_fact", async () => {
    const got = await facts({ "m.md": "---\ntype: feedback\n---\n## Never do these\n\n- push to main without review\n- skip the tests\n\n## Always\n\n- explain why\n" });
    expect(got.map((f) => [f.under, f.text])).toEqual([["Never do these", "push to main without review"], ["Never do these", "skip the tests"], ["Always", "explain why"]]);
    const { block } = writeAbout([fact("1", "push to main without review", { kind: "instruction", under: "Never do these" })], "about-me");
    expect(block).toContain("- Never do these: push to main without review\n");
  });

  it("test_r23_a_list_stays_with_its_lead_in", async () => {
    const got = await facts({ "m.md": "Don't:\n- push to main\n- skip tests\n\nDo these:\n\n1. write tests\n2. run them\n\nPlain words.\n\n- alone\n" });
    expect(got.map((f) => f.text)).toEqual(["Don't:\n- push to main\n- skip tests", "Do these:\n\n1. write tests\n2. run them", "Plain words.", "alone"]);
  });

  it("test_r23_sub_bullets_stay_however_far_they_stand", async () => {
    const got = await facts({ "m.md": "- Never\n   - push\n    - pull\n1. One\n  - two\n- Last\n" });
    expect(got.map((f) => f.text.split("\n")[0])).toEqual(["Never", "One", "Last"]);
    expect(got[0]?.text).toMatch(/push[\s\S]*pull/);
  });

  it("test_r18_the_same_words_under_another_heading_are_another_fact", () => {
    const found = { text: "push to main", under: "Never", kind: "instruction" as const, scope: "all", source: { ...src, ref: "b#0" } };
    const got = matchFacts([found], [fact("1", "push to main", { kind: "instruction", under: "Always" })]);
    expect(got.same).toEqual([]);
    expect([...got.pairs.map((p) => p.found), ...got.fresh]).toHaveLength(1);
  });
});

describe("H5, H6, H7, H9, H10: reading memory", () => {
  // real-setup R3: feedback stays with its project.
  it.fails.each([["under metadata", "metadata:\n  type: feedback"], ["plain", "type: feedback"], ["in quotes", "type: \"feedback\""]])("test_r23_a_colon_in_the_description_keeps_the_type_%s", async (_where, type) => {
    const got = await facts({ "m.md": `---\nname: style\ndescription: PR style: keep it short\n${type}\n---\nBe brief.\n` });
    expect(got.map((f) => [f.text, f.kind, f.scope])).toEqual([["Be brief.", "instruction", "all"]]);
  });

  it.each([`API key is ${"0f3a9c".repeat(6).slice(0, 32)}`, "The password is Sunshine2024!", "password: correcthorsebattery", ["Authorization: Basic Zm9vOmJhcjE", "yMzQ1Njc4"].join(""), "db password hunter2hunter2"])("test_r23_a_key_in_words_is_held_back: %s", async (line) => {
    const got = await collectMemory(await memoryHome({ "m.md": `- ${line}\n- Likes tea\n` }), today);
    expect(got.found.map((f) => f.text)).toEqual(["Likes tea"]);
    expect(got.leftOut).toHaveLength(1);
  });

  it.each(["The password is required on every page.", "Token: refreshed every night by a job", "The key is important to the user", "Keep the auth module simple", "Secret santa is on Friday 2026-12-18"])("test_r23_ordinary_words_are_kept: %s", async (line) => {
    expect((await facts({ "m.md": `- ${line}\n` })).map((f) => f.text)).toEqual([line]);
  });

  it("test_r23_a_deleted_file_in_the_same_home_is_gone_but_a_broken_folder_is_not", async () => {
    const dir = await memoryHome({ "a.md": "In a\n", "b.md": "In b\n" });
    const saved = (await collectMemory(dir, today)).found.map((f, i) => fact(String(i), f.text, { kind: f.kind, scope: f.scope, sources: [f.source] }));
    const folder = join(dir, ".claude/projects", slug(dir, "app"), "memory");
    await rm(join(folder, "b.md"));
    const one = await collectMemory(dir, today);
    expect(matchFacts(one.found, saved, one.wasRead).gone.map((f) => f.text)).toEqual(["In b"]);
    await rm(folder, { recursive: true });
    await symlink("nowhere", folder);
    const broken = await collectMemory(dir, today);
    expect(matchFacts(broken.found, saved, broken.wasRead).gone).toEqual([]);
    expect(broken.leftOut).toHaveLength(1);
    await rm(folder);
    const none = await collectMemory(dir, today);
    expect(matchFacts(none.found, saved, none.wasRead).gone).toHaveLength(2);
  });

  it("test_r23_projects_outside_the_home_and_with_a_longer_name", async () => {
    const dir = await home();
    const inside = slug(dir, "work/app");
    await fill(dir, {
      [`.claude/projects/${inside}/memory/m.md`]: "Inside\n", ".claude/projects/-work-app/memory/m.md": "Outside\n",
      [`.claude/projects/${`${dir}x/app`.replace(/[^A-Za-z0-9]/g, "-")}/memory/m.md`]: "Neighbour\n",
    });
    const scopes = Object.fromEntries((await collectMemory(dir, today)).found.map((f) => [f.text, f.scope]));
    expect(scopes.Inside).toBe("project:work-app");
    expect(scopes.Outside).toBe("project:/work-app");
    expect(new Set(Object.values(scopes)).size).toBe(3);
  });

  it("test_r23_what_is_skipped_is_listed", async () => {
    const dir = await memoryHome({ "MEMORY.md": "- [Tests](tests.md) — how they\n  run on CI\n- Speaks Finnish\n", "NOTE.MD": "Loud\n", "data.txt": "x" });
    await fill(dir, { ".claude/agent-memory/reviewer/MEMORY.md": "Agent words\n" });
    const got = await collectMemory(dir, today);
    expect(got.found.map((f) => f.text).sort()).toEqual(["Loud", "Speaks Finnish"]);
    expect(got.leftOut.map((l) => l.item).sort()).toEqual(["memory of app: data.txt", "memory of your subagents"]);
  });
});

describe("H8: two computers edit one fact in different ways", () => {
  const none = { general: [], personal: [] };
  const only = (...list: Fact[]) => ({ setup: new Map(), keys: [], facts: list });
  it("test_r20_edits_of_different_fields_are_joined", async () => {
    const store = localStore(await home());
    const one = fact("1", "Uses pnpm");
    const base = await store.write(only(one), none);
    await store.write(only({ ...one, scope: "project:app", updated: "2026-12-23" }), base);
    await store.write(only({ ...one, sources: [src, { ...src, ref: "b#0" }] }), base);
    const got = await store.read();
    expect(got.facts.map((f) => [f.scope, f.sources.length, f.updated])).toEqual([["project:app", 2, "2026-12-23"]]);
    expect(got.factClashes).toBeUndefined();
  });

  it("test_r20_a_moved_and_a_corrected_lesson_clash", async () => {
    const store = localStore(await home());
    const lesson = fact("1", "Mocks are fine", { kind: "lesson", home: "general" });
    const base = await store.write(only(lesson), none);
    await store.write(only({ ...lesson, home: "personal" }), base);
    await store.write(only({ ...lesson, text: "Mocks are not fine" }), base);
    const got = await store.read();
    expect(got.factClashes?.map((c) => c.map((f) => f.text).sort())).toEqual([["Mocks are fine", "Mocks are not fine"]]);
    expect(got.facts.map((f) => f.home)).toEqual(["personal"]);
  });
});

describe("H11 and H12: the limit and completeness, checked harder", () => {
  it("test_r24_the_limit_holds_with_windows_line_ends", async () => {
    const list = Array.from({ length: 900 }, (_, i) => fact(String(i), `Rule ${i}`, { kind: "instruction" }));
    const p = await planCodex(nothing, await home({ ".codex/AGENTS.md": "Mine.\r\n" }), {}, list);
    const agents = p.changes.find((c) => c.path === ".codex/AGENTS.md")?.after ?? new Uint8Array();
    const part = /<!-- hermitcrab:about:start -->[\s\S]*<!-- hermitcrab:about:end [0-9a-f]+ -->/.exec(text(agents))?.[0] ?? "";
    expect(part).toContain("\r\n");
    expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(BLOCK_LIMIT);
    expect(part.length).toBeGreaterThan(BLOCK_LIMIT * 0.8);
  });

  it("test_r24_property_every_fact_arrives_whole_exactly_once", async () => {
    const words = fc.string({ unit: fc.constantFrom("a", "b", " ", "\n", "é", "漢", "- ", "#"), minLength: 1, maxLength: 700 }).map((t) => t.trim()).filter(Boolean);
    const kind = fc.constantFrom("instruction", "preference", "fact", "note", "person", "lesson", "project") as fc.Arbitrary<Fact["kind"]>;
    await fc.assert(fc.property(fc.array(fc.tuple(words, kind, fc.constantFrom("all", "project:x", "project:y")), { maxLength: 25 }), (list) => {
      const all = list.map(([t, k, scope], i) => fact(String(i), `<${i}>${t}</${i}>`, { kind: k, scope }));
      const { block, files } = writeAbout(all, "about-me");
      const out = [block, ...[...files.values()].map((f) => text(f.bytes))].join("\n").replace(/\n {2}/g, "\n");
      for (const f of all) expect(out.split(`- ${f.text}\n`)).toHaveLength(2);
    }), { seed: 21, numRuns: 150 });
  });
});
