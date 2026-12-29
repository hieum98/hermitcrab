// Reading memory: lists, types, keys, odd files.
import { rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { writeAbout } from "../../src/connectors/codex/about.ts";
import { matchFacts } from "../../src/core/match.ts";
import type { Fact } from "../../src/core/types.ts";
import { fill, home, type Tree } from "../helpers/homes.ts";

const today = "2026-12-22";
const src = { ai: "claude-code", ref: "a#0", date: today };
const fact = (id: string, t: string, more: Partial<Fact> = {}): Fact => ({ id, text: t, kind: "preference", scope: "all", home: "personal", status: "active", sources: [src], approved: today, updated: today, replaces: [], ...more });
const slug = (dir: string, project: string) => `${dir}/${project}`.replace(/[^A-Za-z0-9]/g, "-");
const memoryHome = async (files: Tree, project = "app") => {
  const dir = await home();
  await fill(dir, Object.fromEntries(Object.entries(files).map(([name, content]) => [`.claude/projects/${slug(dir, project)}/memory/${name}`, content])));
  return dir;
};
const facts = async (files: Tree) => (await collectMemory(await memoryHome(files), today)).found;

describe("claude-code-to-codex, H4: a list keeps its meaning", () => {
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

describe("claude-code-to-codex, H5, H6, H7, H9, H10: reading memory", () => {
  it.each([["under metadata", "metadata:\n  type: feedback"], ["plain", "type: feedback"], ["in quotes", "type: \"feedback\""]])("test_r23_a_colon_in_the_description_keeps_the_type_%s", async (_where, type) => {
    const got = await facts({ "m.md": `---\nname: style\ndescription: PR style: keep it short\n${type}\n---\nBe brief.\n` });
    expect(got.map((f) => [f.text, f.kind, f.scope])).toEqual([["Be brief.", "instruction", "project:app"]]);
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
