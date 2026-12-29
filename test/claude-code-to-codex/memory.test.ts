import { symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { matchFacts } from "../../src/core/match.ts";
import type { Fact } from "../../src/core/types.ts";
import { fill, home, KEY, type Tree } from "./homes.ts";

const today = "2026-12-22";
const slug = (dir: string, project: string) => `${dir}/${project}`.replace(/[^A-Za-z0-9]/g, "-");
/** A made-up home with memory files, per project: { app: { "me.md": "..." } } */
async function withMemory(projects: Record<string, Tree>): Promise<string> {
  const dir = await home();
  for (const [project, files] of Object.entries(projects)) {
    await fill(dir, Object.fromEntries(Object.entries(files).map(([name, content]) => [`.claude/projects/${slug(dir, project)}/memory/${name}`, content])));
  }
  return dir;
}
const typed = (type: string, body: string) => `---\nname: x\ndescription: what this is\ntype: ${type}\n---\n${body}`;
const save = (found: Awaited<ReturnType<typeof collectMemory>>["found"]): Fact[] =>
  found.map((f, i) => ({ id: `f${i}`, text: f.text, kind: f.kind, scope: f.scope, home: "personal", status: "active", sources: [f.source], approved: today, updated: today, replaces: [] }));

describe("R23: memory becomes facts", () => {
  it("test_r23_each_bullet_is_a_fact_with_its_place", async () => {
    const dir = await withMemory({ app: { "notes.md": "# Notes\n\n- Uses pnpm\n- Runs on Node 24\n* Deploys on Fridays\n" } });
    const got = await collectMemory(dir, today);
    expect(got.found.map((f) => [f.text, f.scope, f.kind])).toEqual([["Uses pnpm", "project:app", "note"], ["Runs on Node 24", "project:app", "note"], ["Deploys on Fridays", "project:app", "note"]]);
    expect(got.found.map((f) => f.source)).toEqual([0, 1, 2].map((n) => ({ ai: "claude-code", ref: `projects/${slug(dir, "app")}/memory/notes.md#${n}`, date: today })));
    expect(got.leftOut).toEqual([]);
  });

  it.each([
    ["user", "Works on compilers.", "fact", "all"], ["user", "Prefers short answers.", "preference", "all"],
    ["project", "The launch moved to May.", "project", "project:app"], ["reference", "Bugs are tracked in Linear.", "note", "project:app"],
  ])("test_r23_type_%s: %s", async (type, body, kind, scope) => {
    const got = await collectMemory(await withMemory({ app: { "m.md": typed(type, `${body}\n`) } }), today);
    expect(got.found.map((f) => [f.text, f.kind, f.scope])).toEqual([[body, kind, scope]]);
  });

  // real-setup R3: feedback stays with its project.
  it.fails("test_r23_type_feedback: Never push without asking.", async () => {
    const got = await collectMemory(await withMemory({ app: { "m.md": typed("feedback", "Never push without asking.\n") } }), today);
    expect(got.found.map((f) => [f.text, f.kind, f.scope])).toEqual([["Never push without asking.", "instruction", "all"]]);
  });

  it("test_r23_the_type_may_stand_under_metadata", async () => {
    const got = await collectMemory(await withMemory({ app: { "m.md": "---\nname: x\nmetadata:\n  type: feedback\n---\nBe brief.\n" } }), today);
    expect(got.found[0]?.kind).toBe("instruction");
  });

  it("test_r23_the_reason_stays_with_the_rule", async () => {
    const body = "Use real databases in tests.\n\n**Why:** mocks hid a broken migration.\n\n**How to apply:** in every integration test.";
    const got = await collectMemory(await withMemory({ app: { "m.md": typed("feedback", `${body}\n`) } }), today);
    expect(got.found.map((f) => f.text)).toEqual([body]);
  });

  it("test_r23_paragraphs_lists_and_code", async () => {
    const got = await collectMemory(await withMemory({ app: { "m.md": "First paragraph\nover two lines.\n\nSecond one.\n\n1. Build\n   with make\n2. Test\n   - unit\n   - end to end\n\nRun this:\n\n```sh\nmake\n\nmake test\n```\n\n---\n\nLast.\n" } }), today);
    expect(got.found.map((f) => f.text)).toEqual(["First paragraph\nover two lines.", "Second one.", "Build\nwith make", "Test\n- unit\n- end to end", "Run this:\n\n```sh\nmake\n\nmake test\n```", "Last."]);
  });

  it("test_r23_a_long_passage_stays_whole_as_a_note", async () => {
    const long = `Prefers ${"a lot of detail ".repeat(40)}always.`;
    const got = await collectMemory(await withMemory({ app: { "m.md": typed("user", `${long}\n\nShort one.\n`) } }), today);
    expect(got.found.map((f) => [f.text, f.kind])).toEqual([[long, "note"], ["Short one.", "fact"]]);
  });

  it("test_r23_the_index_gives_only_its_own_lines", async () => {
    const got = await collectMemory(await withMemory({ app: { "MEMORY.md": "# Memory\n- [Testing](testing.md) — how tests run\n- [Style](sub/style.md)\n- Speaks Finnish\n", "testing.md": "Uses vitest.\n" } }), today);
    expect(got.found.map((f) => f.text).sort()).toEqual(["Speaks Finnish", "Uses vitest."]);
  });

  it("test_r23_an_edited_bullet_is_an_update", async () => {
    const dir = await withMemory({ app: { "m.md": "- Uses npm for packages\n- Runs on Node 22\n" } });
    const saved = save((await collectMemory(dir, today)).found);
    await fill(dir, { [`.claude/projects/${slug(dir, "app")}/memory/m.md`]: "- Uses npm for packages\n- Runs on Node 24\n" });
    const again = await collectMemory(dir, today);
    const got = matchFacts(again.found, saved, again.wasRead);
    expect(got.updates.map((u) => [u.fact.text, u.found.text])).toEqual([["Runs on Node 22", "Runs on Node 24"]]);
    expect([got.fresh, got.gone]).toEqual([[], []]);
  });

  it("test_r23_a_deleted_file_is_gone_but_an_unreadable_one_is_not", async () => {
    const dir = await withMemory({ app: { "a.md": "In file a\n", "b.md": "In file b\n" } });
    const first = await collectMemory(dir, today);
    const saved = save(first.found);
    expect(saved).toHaveLength(2);
    const file = join(dir, ".claude/projects", slug(dir, "app"), "memory/b.md");
    await writeFile(file, Buffer.from([0xff, 0xfe, 0xd8]));
    const broken = await collectMemory(dir, today);
    expect(broken.leftOut).toHaveLength(1);
    expect(matchFacts(broken.found, saved, broken.wasRead).gone).toEqual([]);
    const other = await collectMemory(await withMemory({ app: { "a.md": "In file a\n" } }), today);
    expect(matchFacts(other.found, saved, other.wasRead).gone.map((f) => f.text)).toContain("In file b");
  });

  it("test_r23_text_that_holds_a_key_is_held_back", async () => {
    const got = await collectMemory(await withMemory({ app: { "m.md": `- The token is ${KEY}\n- Likes tea\n` } }), today);
    expect(got.found.map((f) => f.text)).toEqual(["Likes tea"]);
    expect(got.leftOut).toHaveLength(1);
    expect(got.leftOut[0]?.reason).toMatch(/key/);
    expect(JSON.stringify(got)).not.toContain(KEY);
  });

  it("test_r23_projects_keep_their_names_apart", async () => {
    const dir = await withMemory({ app: { "m.md": "One\n" }, "work/other-app": { "m.md": "Two\n" }, "": { "m.md": "Three\n" } });
    expect((await collectMemory(dir, today)).found.map((f) => [f.text, f.scope]).sort()).toEqual([["One", "project:app"], ["Three", "project:home"], ["Two", "project:work-other-app"]]);
  });

  it("test_r23_no_memory_and_odd_folders", async () => {
    expect((await collectMemory(await home(), today)).found).toEqual([]);
    const dir = await withMemory({ app: { "m.md": "One\n", "sub/deep.md": "Deep\n", "image.png": "x" } });
    await symlink("/etc", join(dir, ".claude/projects", slug(dir, "app"), "memory/out"));
    await fill(dir, { ".claude/projects/stray.jsonl": "chat text\n" });
    const got = await collectMemory(dir, today);
    expect(got.found.map((f) => f.text).sort()).toEqual(["Deep", "One"]);
  });

  it("test_r23_memory_kept_in_another_folder_is_reported", async () => {
    const got = await collectMemory(await home({ ".claude/settings.json": JSON.stringify({ autoMemoryDirectory: "/elsewhere" }) }), today);
    expect(got.leftOut.map((l) => l.item)).toEqual(["memory"]);
  });
});
