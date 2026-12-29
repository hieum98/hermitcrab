// What the fresh review of milestone 1 found: each of these went wrong before.
import { readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { writeAbout } from "../../src/connectors/codex/about.ts";
import { findMisfits } from "../../src/connectors/codex/misfits.ts";
import type { Fact } from "../../src/core/types.ts";
import { machine, PORT, saved } from "../claude-code-to-codex/cli.ts";
import { fill, home } from "../claude-code-to-codex/homes.ts";
import { press } from "../self-check/press.ts";
import { account, quick, slug, typed, withProjects } from "./setup.ts";

const read = (dir: string, path: string) => readFile(join(dir, path), "utf8").catch(() => "");
const projects = (dir: string) => read(dir, ".agents/skills/about-me/projects.md");
const block = async (dir: string) => /<!-- hermitcrab:about:start -->[\s\S]*<!-- hermitcrab:about:end [0-9a-f]+ -->/.exec(await read(dir, ".codex/AGENTS.md"))?.[0] ?? "";
const port = async (dir: string, more = "") => press(`${PORT} --yes --no-ai${more}`, dir, [], { env: quick(dir) });
const note = (dir: string, folder: string, file: string) => `.claude/projects/${slug(folder.startsWith("/") ? folder : join(dir, folder))}/memory/${file}`;
const headings = async (dir: string) => (await projects(dir)).match(/^#{2,3} .*$/gm);
const scopes = async (dir: string) => Object.fromEntries((await collectMemory(dir, "2026-12-28")).found.map((f) => [f.text, f.scope]));
const QUIET = /nothing has changed, so nothing is written/;
/** A rule with its reason under it. */
const rule = (name: string) => `- Rule ${name}.\n\n**Why:** reason ${name}.\n`;
/** The rules in the order they arrived, each only with its own reason right below. */
const order = async (dir: string) => [...(await projects(dir)).matchAll(/^- Rule (\w+)\.\n\s*\n? *(?:- )?\*\*Why:\*\* reason (\w+)\.$/gm)].map(([, a, b]) => (a === b ? a : `${a} with the reason of ${b}`));

describe("R5: the order holds after the memory changes", () => {
  it("test_r5_a_rule_put_in_front_or_taken_out_keeps_every_reason_at_its_rule", async () => {
    const dir = await withProjects({ app: { "a.md": typed("feedback", ["one", "two"].map(rule).join("\n")) } }, { "app/x": "" });
    await port(dir);
    expect(await order(dir)).toEqual(["one", "two"]);
    for (const names of [["zero", "one", "between", "two"], ["one", "two", "last"], ["two", "last", "one"]]) {
      await fill(dir, { [note(dir, "app", "a.md")]: typed("feedback", names.map(rule).join("\n")) });
      await port(dir);
      // With --yes, a rule that was taken out stays in the store, still with its own reason.
      expect((await order(dir)).filter((name) => names.includes(name ?? "") || name?.includes(" "))).toEqual(names);
      expect((await port(dir)).said).toMatch(QUIET);
    }
  });

  it("test_r5_the_store_keeps_the_same_order_for_another_computer", async () => {
    const dir = await withProjects({ app: { "a.md": typed("project", "- One.\n- Two.\n- Three.\n") } }, { "app/x": "" });
    await port(dir);
    await fill(dir, { [note(dir, "app", "a.md")]: typed("project", "- Three.\n- One.\n- Two.\n") });
    await port(dir);
    expect((await projects(dir)).match(/^- .*$/gm)).toEqual(["- Three.", "- One.", "- Two."]);
    const place = Object.fromEntries((await saved(dir)).facts.map((f) => [f.text, f.sources.map((s) => s.ref.replace(/^.*#/, ""))]));
    expect(place).toEqual({ "Three.": ["0"], "One.": ["1"], "Two.": ["2"] });
  });

  it("test_r5_a_renamed_file_and_a_line_that_moved_to_another_file", async () => {
    const dir = await withProjects({ app: { "data_rules.md": typed("project", "- One.\n- Two.\n"), "z.md": typed("project", "- See [[data-rules]].\n") } }, { "app/x": "" });
    await port(dir);
    await rename(join(dir, note(dir, "app", "data_rules.md")), join(dir, note(dir, "app", "data-rules.md")));
    await port(dir);
    expect(await headings(dir)).toEqual(["## ~/app", "### data-rules", "### z"]);
    await fill(dir, { [note(dir, "app", "data-rules.md")]: typed("project", "- One.\n"), [note(dir, "app", "z.md")]: typed("project", "- See [[data-rules]].\n- Two.\n") });
    await port(dir);
    expect(await projects(dir)).toMatch(/### data-rules\n\n- One\.\n\n### z\n\n- See \[\[data-rules\]\]\.\n- Two\.\n/);
    expect((await port(dir)).said).toMatch(QUIET);
  });

  it("test_r5_a_line_that_stands_in_two_files_stays_put", async () => {
    const dir = await withProjects({ app: { "a.md": typed("project", "- Same.\n- One.\n- Same.\n"), "b.md": typed("project", "- Same.\n") } }, { "app/x": "" });
    await port(dir);
    expect((await port(dir)).said).toMatch(QUIET);
    await rm(join(dir, note(dir, "app", "a.md")));
    await port(dir);
    expect(await projects(dir)).toMatch(/### b\n\n- Same\.\n/);
    expect((await port(dir)).said).toMatch(QUIET);
  });

  it("test_r5_a_store_from_another_computer_then_quiet", async () => {
    const dir = await withProjects({ app: { "a.md": typed("project", "- One.\n- Two.\n") } }, { "app/x": "" });
    await port(dir);
    await rm(join(machine(dir), "state.json"));
    await fill(dir, { [note(dir, "app", "a.md")]: typed("project", "- Two.\n- One.\n") });
    await port(dir);
    const first = await projects(dir);
    expect((await port(dir)).said).toMatch(QUIET);
    expect(await projects(dir)).toBe(first);
    expect(first).toMatch(/- Two\.\n- One\./);
  });

  it("test_r5_a_second_port_is_quiet_also_after_a_line_was_changed_for_codex", async () => {
    const dir = await withProjects({ app: { "a.md": typed("project", "- One.\n- Two.\n") } }, { "app/x": "", ".claude/CLAUDE.md": "Search with a Sonnet subagent.\n" });
    await port(dir);
    expect((await saved(dir)).fixes).toHaveLength(1);
    const { version } = await saved(dir);
    expect((await port(dir)).said).toMatch(/nothing has changed since the last push[\s\S]*nothing has changed, so nothing is written/);
    expect((await saved(dir)).version).toEqual(version);
    await fill(dir, { [note(dir, "app", "a.md")]: typed("project", "- Two.\n- One.\n") });
    expect((await port(dir)).said).toMatch(/the same memory, in another order/);
  });

  it("test_r5_the_same_reason_twice_stays_at_both_rules", async () => {
    const dir = await withProjects({ app: { "a.md": typed("feedback", "- Rule one.\n\n**Why:** Sam asked for it.\n\n- Rule two.\n\n**Why:** Sam asked for it.\n\nTurned down:\n- loss terms\n\n**Why:** Sam asked for it.\n\n- Rule three.\n") } }, { "app/x": "" });
    await port(dir);
    expect((await projects(dir)).match(/\*\*Why:\*\* Sam asked for it\./g)).toHaveLength(3);
    expect(await projects(dir)).toMatch(/^- Rule three\.$/m);
  });

  it("test_r5_facts_approved_on_different_days_still_stand_in_the_files_order", () => {
    const fact = (text: string, n: number, updated: string): Fact => ({ id: text, text, kind: "project", scope: "project:app", home: "personal", status: "active", sources: [{ ai: "claude-code", ref: `projects/-app/memory/a.md#${n}`, date: updated }], approved: updated, updated, replaces: [] });
    const { files } = writeAbout([fact("Tenth", 10, "2026-12-28"), fact("Second", 2, "2026-12-01"), fact("First", 1, "2026-12-20")], "about-me");
    expect(new TextDecoder().decode(files.get("projects.md")?.bytes).match(/^- .*$/gm)).toEqual(["- First", "- Second", "- Tenth"]);
  });
});

describe("R5 and R6: which folder a memory belongs to", () => {
  it("test_r5_a_project_called_home_isn_t_the_home_folder", async () => {
    const dir = await withProjects({ home: { "a.md": typed("feedback", "- Said in the project.\n") } }, { "home/x": "" });
    await fill(dir, { [`.claude/projects/${slug(dir)}/memory/h.md`]: typed("project", "- Said at home.\n") });
    await port(dir);
    expect(await projects(dir)).toMatch(/^## home\n\n### h\n\n- Said at home\.\n/m);
    expect(await projects(dir)).toMatch(/^## ~\/home\n\n### a\n\n- Said in the project\.\n/m);
    const bare = await withProjects({}, { "home/x": "" });
    await fill(bare, { ".claude.json": account([join(bare, "home")]), [`.claude/projects/${slug(bare)}/memory/h.md`]: typed("project", "- Said at home.\n") });
    await port(bare);
    expect(await headings(bare)).toEqual(["## home", "### h"]);
    expect(await block(bare)).not.toContain("~/home");
  });

  it("test_r5_a_folder_with_a_dot_and_its_namesake", async () => {
    const dir = await withProjects({ ".claude": { "a.md": typed("feedback", "- From dot claude.\n") }, claude: { "a.md": typed("feedback", "- From claude.\n") }, ".nvim": { "a.md": typed("feedback", "- From dot nvim.\n") }, nvim: { "a.md": typed("feedback", "- From nvim.\n") } }, { "claude/x": "", ".nvim/x": "", "nvim/x": "" });
    await port(dir);
    const text = await projects(dir);
    for (const [folder, line] of [["~/claude", "claude"], ["~/.nvim", "dot nvim"], ["~/nvim", "nvim"]]) expect(text).toContain(`## ${folder}\n\n### a\n\n- From ${line}.\n`);
    expect(text).toContain("- From dot claude.");
    expect(await headings(dir)).toHaveLength(8);
  });

  it("test_r5_a_folder_that_s_gone_doesn_t_lend_its_memory_to_a_look_alike", async () => {
    const dir = await withProjects({ "web-app": { "a.md": typed("project", "- Ships in May.\n") } });
    await fill(dir, { "web/app/x": "", ".claude.json": account([join(dir, "web-app"), join(dir, "web/app")]) });
    await port(dir);
    expect(await headings(dir)).toEqual(["## web-app", "### a"]);
  });

  it("test_r6_look_alikes_are_both_named_in_the_block", async () => {
    const dir = await withProjects({ "my-app": { "a.md": typed("feedback", "- Never deploy on Friday.\n") } });
    await fill(dir, { "my-app/x": "", "my_app/x": "", ".claude.json": account(["my-app", "my_app"].map((n) => join(dir, n))) });
    await port(dir);
    expect(await headings(dir)).toEqual(["## my-app", "### a"]);
    for (const name of ["my-app", "my_app"]) expect(await block(dir)).toContain(`\`~/${name}\``);
  });

  it("test_r5_a_folder_listed_by_a_links_name_is_one_folder", async () => {
    const real = await home({ "x/f": "" });
    const at = join(await home(), "projects");
    await symlink(real, at);
    const both = await withProjects({ [join(real, "x")]: { "a.md": typed("feedback", "- By its real name.\n") }, [join(at, "x")]: { "a.md": typed("feedback", "- By the link.\n") } });
    await fill(both, { ".claude.json": account([join(at, "x")]) });
    await port(both);
    expect((await headings(both))?.filter((h) => h.startsWith("## "))).toEqual([`## ${join(at, "x")}`]);
    for (const line of ["- By its real name.", "- By the link."]) expect(await projects(both)).toContain(line);
    expect((await block(both)).split(join(at, "x"))).toHaveLength(2);
  });

  it("test_r4_memory_under_a_links_name_for_the_home_folder", async () => {
    const dir = await home();
    const at = join(await home(), "me");
    await symlink(dir, at);
    await withProjects({}, { "app/x": "", ".claude.json": account([at, join(at, "app")]), [`.claude/projects/${slug(at)}/memory/h.md`]: typed("feedback", "- Said at home.\n"), [`.claude/projects/${slug(at)}-app/memory/a.md`]: typed("feedback", "- Said in the app.\n") }, dir);
    expect(await scopes(dir)).toEqual({ "Said at home.": "all", "Said in the app.": "project:app" });
    await port(dir);
    expect((await headings(dir))?.[0]).toBe("## ~/app");
  });

  it("test_r5_a_damaged_claude_json_changes_nothing_that_was_written", async () => {
    const dir = await withProjects({ app: { "a.md": typed("feedback", "- One.\n") } }, { "app/x": "" });
    await port(dir);
    const before = [await projects(dir), await block(dir)];
    const whole = await read(dir, ".claude.json");
    await writeFile(join(dir, ".claude.json"), whole.slice(0, 50));
    await fill(dir, { [note(dir, "app", "b.md")]: typed("feedback", "- Two.\n") });
    const { said } = await port(dir);
    expect([await projects(dir), await block(dir)]).toEqual(before);
    expect(said).toMatch(/about you.*\.claude\.json couldn't be read/);
    await writeFile(join(dir, ".claude.json"), whole);
    await port(dir);
    expect(await projects(dir)).toContain("- Two.");
    const first = await withProjects({ app: { "a.md": typed("feedback", "- One.\n") } }, { ".claude.json": "{" });
    await port(first);
    expect(await headings(first)).toEqual(["## app", "### a"]);
  });
});

describe("R6 and R13: names in what Codex reads", () => {
  const fact = (name: string): Fact => ({ id: name, text: `Rule of ${name}`, kind: "instruction", scope: `project:${name}`, home: "personal", status: "active", sources: [{ ai: "claude-code", ref: `projects/${name}/memory/a.md#0`, date: "d" }], approved: "d", updated: "d", replaces: [] });

  it("test_r6_a_very_long_folder_is_counted_and_the_others_are_named", () => {
    const place = (path: string) => ({ heading: path, folders: [path] });
    const long = `/data/${"long folder name/".repeat(70)}`;
    const { block } = writeAbout(["aaa", "web", "zed"].map(fact), "about-me", true, new Map([["aaa", place(long)], ["web", place("~/web")], ["zed", place("~/zed")]]));
    expect(block).toContain("`~/web`, `~/zed`, and 1 more");
    expect(writeAbout([fact("aaa")], "about-me", true, new Map([["aaa", place(long)]])).block).toMatch(/1 project\b/);
  });

  it("test_r13_a_key_in_a_folders_name_that_only_secretlint_knows", async () => {
    const key = ["dckr", "pat", "MADEUPmadeup0123456789MADEU"].join("_");
    const dir = await withProjects({ app: { "a.md": typed("feedback", "- One.\n") } });
    await fill(dir, { "app/x": "", [`${key}/CLAUDE.md`]: "x\n", ".claude.json": account(["app", key].map((n) => join(dir, n))) });
    const { said } = await port(dir);
    expect(`${said}\n${await block(dir)}\n${await projects(dir)}`).not.toContain(key);
    expect(said).toMatch(/1 project.*name/);
  });

  it("test_r5_odd_signs_in_names_bring_nothing_of_their_own", async () => {
    const dir = await withProjects({ app: { "a\u0007b`c\u202ed.md": typed("project", "- One.\n") }, "we\u202eb": { "a.md": typed("project", "- Two.\n") }, "ti`ck": { "a.md": typed("project", "- Three.\n") } }, { "app/x": "", "we\u202eb/x": "", "ti`ck/x": "" });
    await port(dir);
    const text = `${await projects(dir)}\n${await block(dir)}`;
    expect(text).toContain("### abcd\n");
    expect(text).not.toMatch(/[\u0007\u202e]/);
    expect(text).not.toContain("ti`ck");
  });

  it("test_r5_only_real_projects_get_a_folder", async () => {
    const dir = await withProjects({ app: { "a.md": typed("project", "- One.\n") }, file: { "a.md": typed("project", "- Two.\n") }, ".codex/x": { "a.md": typed("project", "- Three.\n") } }, { "app/x": "", file: "not a folder\n", ".codex/x/y": "" });
    await fill(dir, { ".claude.json": account([dir, join(dir, "app"), join(dir, "file"), join(dir, ".codex/x")]) });
    await port(dir);
    const line = (await block(dir)).split("\n").find((l) => l.includes("~/app")) ?? "";
    expect(line.match(/`[~/][^`]*`/g)).toEqual(["`~/app`"]);
  });
});

describe("R2: quotes and code, once more", () => {
  const MODELS = [{ name: "gpt-6-sol", about: "For everyday work" }, { name: "gpt-6-luna", about: "Fast and affordable" }];
  const fixed = (line: string) => findMisfits({ setup: new Map([["rules/a.md", { bytes: new TextEncoder().encode(`${line}\n`), executable: false }]]), facts: [] }, MODELS, false)[0]?.fixes[0]?.to;

  it("test_r2_every_kind_of_quote_and_code_span", () => {
    const wanted = {
      "Set ``model: sonnet`` for helpers.": "Set ``model: gpt-6-luna`` for helpers.",
      "Say “use Sonnet for this” to it.": "Say “use gpt-6-luna for this” to it.",
      "Say ‘use Sonnet for this’ to it.": "Say ‘use gpt-6-luna for this’ to it.",
      "Say 'use Sonnet for this' to it.": "Say 'use gpt-6-luna for this' to it.",
      "`use Sonnet and WebSearch`": "`use gpt-6-luna and web search`",
      "`Use MultiEdit with sonnet`": "`Use apply_patch with gpt-6-luna`",
      "Run `WebSearch now`, then use Sonnet.": "Run `web search now`, then use `gpt-6-luna`.",
      "Take `MultiEdit` and use Sonnet.": "Take `apply_patch` and use `gpt-6-luna`.",
      "The 24\" screen: use Sonnet, not the 27\" one.": "The 24\" screen: use `gpt-6-luna`, not the 27\" one.",
      "The users' rule: use Sonnet for the teams' work.": "The users' rule: use `gpt-6-luna` for the teams' work.",
      "**use Sonnet**": "**use `gpt-6-luna`**",
    };
    expect(Object.fromEntries(Object.keys(wanted).map((line) => [line, fixed(line)]))).toEqual(wanted);
  });
});

describe("R3: the type, however it's written", () => {
  it.each([["nested", (type: string) => `metadata:\n  type: ${type}\n`], ["at the top", (type: string) => `type: ${type}\n`]])("test_r3_a_colon_in_the_description_keeps_the_type_%s", async (_name, head) => {
    const text = (type: string, line: string) => `---\nname: x\ndescription: Sam said: do it\n${head(type)}---\n- ${line}\n`;
    const dir = await withProjects({ app: { "a.md": text("feedback", "Do it."), "b.md": text("user", "Prefers tea.") } });
    expect((await collectMemory(dir, "2026-12-28")).found.map(({ text, kind, scope }) => [text, kind, scope])).toEqual([["Do it.", "instruction", "project:app"], ["Prefers tea.", "preference", "all"]]);
  });
});
