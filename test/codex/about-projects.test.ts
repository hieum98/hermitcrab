// Where memory counts, and a project's part of about-me.
import { mkdir, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { BLOCK_LIMIT } from "../../src/connectors/codex/about.ts";
import { PORT } from "../helpers/cli.ts";
import { fill, home } from "../helpers/homes.ts";
import { press } from "../helpers/press.ts";
import { account, quick, slug, typed, withProjects } from "../helpers/projects.ts";

const read = (dir: string, path: string) => readFile(join(dir, path), "utf8").catch(() => "");
const projects = (dir: string) => read(dir, ".agents/skills/about-me/projects.md");
const block = async (dir: string) => /<!-- hermitcrab:about:start -->[\s\S]*<!-- hermitcrab:about:end [0-9a-f]+ -->/.exec(await read(dir, ".codex/AGENTS.md"))?.[0] ?? "";
const port = async (dir: string) => press(`${PORT} --yes --no-ai`, dir, [], { env: quick(dir) });

describe("real-setup, R3 and R4: where memory counts", () => {
  const scopes = async (dir: string) => Object.fromEntries((await collectMemory(dir, "2026-12-28")).found.map((f) => [f.text, f.scope]));

  it("test_r3_feedback_stays_with_its_project_and_facts_about_the_user_count_everywhere", async () => {
    const dir = await withProjects({ app: { "a.md": typed("feedback", "- Run at most 10 helpers.\n"), "b.md": typed("user", "- Works on compilers.\n"), "c.md": typed("project", "- Ships in May.\n") } });
    await fill(dir, { "app/x": "", [`.claude/projects/${slug(dir)}/memory/h.md`]: typed("feedback", "- Never push without asking.\n") });
    expect(await scopes(dir)).toEqual({ "Run at most 10 helpers.": "project:app", "Works on compilers.": "all", "Ships in May.": "project:app", "Never push without asking.": "all" });
    await port(dir);
    expect(await block(dir)).toContain("Never push without asking.");
    expect(await block(dir)).not.toContain("Run at most 10 helpers.");
    expect(await projects(dir)).toMatch(/^## ~\/app\n[\s\S]*- Run at most 10 helpers\./m);
  });

  it("test_r4_a_home_behind_a_link", async () => {
    const real = await home();
    const at = join(await home(), "me");
    await symlink(real, at);
    await fill(real, { [`.claude/projects/${slug(real)}/memory/h.md`]: typed("feedback", "- Said at home.\n"), [`.claude/projects/${slug(real)}-app/memory/a.md`]: typed("project", "- Said in the app.\n"), [`.claude/projects/${slug(at)}-web/memory/a.md`]: typed("project", "- Said in the web.\n") });
    expect(await scopes(at)).toEqual({ "Said at home.": "all", "Said in the app.": "project:app", "Said in the web.": "project:web" });
  });
});

describe("real-setup, R5: a project's part of about-me", () => {
  it("test_r5_is_headed_by_the_real_folder_and_grouped_by_file_in_order", async () => {
    const outside = join(await home(), "data_sets");
    await mkdir(outside, { recursive: true });
    const dir = await withProjects({
      my_app: {
        "reviews.md": typed("feedback", "The user turned down:\n- many loss terms\n- index networks\n\n**Why:** it is for real use.\n\nSee [[data-rules]].\n"),
        "data-rules.md": typed("project", "- First rule.\n- Second rule.\n"),
      },
      [outside]: { "MEMORY.md": "- Kept in the index.\n" },
      gone: { "old.md": typed("project", "- From a folder that is gone.\n") },
    });
    await mkdir(join(dir, "my_app"));
    await port(dir);
    const text = await projects(dir);
    expect(text).toMatch(/^## ~\/my_app\n\n### data-rules\n\n- First rule\.\n- Second rule\.\n\n### reviews\n\n- The user turned down:\n {2}- many loss terms\n {2}- index networks\n(?: *\n)?(?:- | {2})\*\*Why:\*\* it is for real use\.\n- See \[\[data-rules\]\]\.$/m);
    expect(text).toMatch(new RegExp(`^## ${outside}\\n\\n(?:### MEMORY\\n\\n)?- Kept in the index\\.$`, "m"));
    expect(text).toMatch(/^## gone\n\n### old\n\n- From a folder that is gone\.$/m);
  });

  it("test_r5_two_folders_that_look_alike_keep_the_plain_name", async () => {
    const dir = await withProjects({ "my-app": { "a.md": typed("project", "- Ships in May.\n") }, web: { "a.md": typed("project", "- Ships in June.\n") } });
    await fill(dir, { "my-app/x": "", "my_app/x": "", "web/x": "", ".claude.json": account(["my-app", "my_app", "web"].map((name) => join(dir, name))) });
    await port(dir);
    expect((await projects(dir)).match(/^## .*$/gm)).toEqual(["## my-app", "## ~/web"]);
  });

  it("test_r5_a_second_port_changes_nothing", async () => {
    const dir = await withProjects({ app: { "a.md": typed("feedback", "- Run at most 10 helpers.\n"), "b.md": typed("project", "- Ships in May.\n") } }, { "app/x": "" });
    await port(dir);
    expect(await projects(dir)).toContain("## ~/app\n\n### a\n");
    expect((await port(dir)).said).toMatch(/nothing has changed, so nothing is written/);
  });
});

describe("real-setup, R6: the block names the folders", () => {
  it("test_r6_says_to_open_about_me_first_when_working_there", async () => {
    const dir = await withProjects({ app: { "a.md": typed("feedback", "- Run at most 10 helpers.\n") }, web: { "a.md": typed("project", "- Ships in May.\n") } }, { "app/x": "", "web/x": "" });
    await port(dir);
    const line = (await block(dir)).split("\n").find((l) => l.includes("~/app")) ?? "";
    expect(line).toContain("~/web");
    expect(line).toMatch(/\bopen\b.*`about-me`.*\bfirst\b/i);
  });

  it("test_r6_without_facts_of_a_project_nothing_is_said", async () => {
    const dir = await withProjects({ app: { "a.md": typed("user", "- Works on compilers.\n") }, web: { "a.md": typed("feedback", "- Be kind.\n") } }, { "app/x": "", "web/x": "" });
    await port(dir);
    expect(await block(dir)).toContain("~/web");
    expect(await block(dir)).not.toContain("~/app");
  });

  it("test_r6_many_folders_stay_within_the_limit_and_the_rest_is_counted", async () => {
    const names = Array.from({ length: 120 }, (_, i) => `${"long-name-".repeat(3)}${String(i).padStart(3, "0")}`);
    const dir = await withProjects({ ...Object.fromEntries(names.map((name) => [name, { "a.md": typed("project", `- Fact of ${name}.\n`) }])), app: { "me.md": typed("user", Array.from({ length: 60 }, (_, i) => `- Prefers thing number ${i} over all the others that were tried.\n`).join("")) } });
    await fill(dir, Object.fromEntries(names.map((name) => [`${name}/x`, ""])));
    await port(dir);
    const text = await block(dir);
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(BLOCK_LIMIT);
    const named = names.filter((name) => text.includes(`~/${name}`)).length;
    expect(named).toBeGreaterThan(5);
    expect(text).toMatch(new RegExp(`\\b${120 - named} more\\b`));
    expect(text).toContain("Prefers thing number 0 ");
  });
});
