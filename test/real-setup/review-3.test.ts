// What the fresh review of milestone 3 found: each of these went wrong before, or had no test.
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyPlan, undoLast } from "../../src/apply/apply.ts";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { placesByName, readProjects } from "../../src/connectors/claude-code/projects.ts";
import { planLinks } from "../../src/connectors/codex/links.ts";
import { findMisfits } from "../../src/connectors/codex/misfits.ts";
import type { Change } from "../../src/core/types.ts";
import { machine, PORT, saved } from "../claude-code-to-codex/cli.ts";
import { fill, home, type Tree } from "../claude-code-to-codex/homes.ts";
import { press } from "../self-check/press.ts";
import { account, quick, slug, typed, withProjects } from "./setup.ts";

const read = (dir: string, path: string) => readFile(join(dir, path), "utf8").catch(() => "");
const port = (dir: string) => press(`${PORT} --yes --no-ai`, dir, [], { env: quick(dir) });
const report = async (dir: string) => (await collectClaudeCode(dir)).leftOut.filter(({ item }) => item !== "settings.json").map(({ item, reason }) => `${item}: ${reason}`);
const skill = (name: string) => `---\nname: ${name}\ndescription: d\n---\nDo it.\n`;
const settings = (more: Record<string, unknown>) => ({ ".claude/settings.json": JSON.stringify(more) });
async function withPlugin(files: Tree, more: { settings?: Record<string, unknown>; entry?: (path: string) => unknown } = {}): Promise<string> {
  const dir = await home({ ".claude/CLAUDE.md": "Be brief.\n", ...settings({ enabledPlugins: { "desk@shop": true }, ...more.settings }) });
  const at = ".claude/plugins/cache/shop/desk/1.0.0";
  await mkdir(join(dir, at), { recursive: true });
  const entry = more.entry ?? ((path: string) => [{ scope: "user", installPath: path }]);
  await fill(dir, { ".claude/plugins/installed_plugins.json": JSON.stringify({ version: 2, plugins: { "desk@shop": entry(join(dir, at)) } }), ...Object.fromEntries(Object.entries(files).map(([path, value]) => [`${at}/${path}`, value])) });
  return dir;
}
/** Joined at run time, so that no scanner takes it for a real one. */
const DOCKER = ["dckr", "pat", "MADEUPmadeup0123456789MADEU"].join("_");

describe("R5: a bullet and the bold paragraph after it", () => {
  const found = async (type: string, body: string, atHome = false) => {
    const dir = await withProjects(atHome ? {} : { app: { "a.md": typed(type, body) } });
    if (atHome) await fill(dir, { [`.claude/projects/${slug(dir)}/memory/a.md`]: typed(type, body) });
    return (await collectMemory(dir, "2026-12-28")).found.map(({ text, kind }) => [text, kind]);
  };

  it("test_r5_only_a_label_with_a_colon_belongs_to_the_bullet_above", async () => {
    expect((await found("user", "- Prefers tea.\n\n**Use tabs** in Makefiles.\n\n**Never push** to main.\n")).map(([text]) => text)).toEqual(["Prefers tea.", "**Use tabs** in Makefiles.\n\n**Never push** to main."]);
    expect((await found("feedback", "- Rule.\n\n**Why:** a.\n\n**How to apply**: b.\n")).map(([text]) => text)).toEqual(["Rule.\n\n**Why:** a.\n\n**How to apply**: b."]);
  });

  it("test_r5_a_long_reason_doesn_t_make_a_short_rule_a_note", async () => {
    const long = "word ".repeat(120).trim();
    expect(await found("feedback", `- Never push without asking.\n\n**Why:** ${long}\n`, true)).toEqual([[`Never push without asking.\n\n**Why:** ${long}`, "instruction"]]);
    expect((await found("feedback", `- ${long}\n\n**Why:** short.\n`, true)).map(([, kind]) => kind)).toEqual(["note"]);
  });

  it("test_r5_a_line_that_left_and_came_back_in_another_file", async () => {
    const dir = await withProjects({ app: { "a.md": typed("project", "- One.\n- Two.\n"), "b.md": typed("project", "- Three.\n") } }, { "app/x": "" });
    const at = (file: string) => `.claude/projects/${slug(join(dir, "app"))}/memory/${file}`;
    await port(dir);
    await fill(dir, { [at("a.md")]: typed("project", "- One.\n") });
    await port(dir);
    await fill(dir, { [at("b.md")]: typed("project", "- Three.\n- Two.\n") });
    await port(dir);
    expect(await read(dir, ".agents/skills/about-me/projects.md")).toMatch(/### a\n\n- One\.\n\n### b\n\n- Three\.\n- Two\.\n/);
    expect((await port(dir)).said).toMatch(/nothing has changed, so nothing is written/);
  });

  it("test_r5_a_fact_from_two_projects_keeps_its_first_place", async () => {
    const dir = await withProjects({ app: { "a.md": typed("user", "- Likes tea.\n") }, web: { "b.md": typed("user", "- Likes tea.\n- Likes rain.\n") } }, { "app/x": "", "web/x": "" });
    await port(dir);
    const refs = async () => (await saved(dir)).facts.find(({ text }) => text === "Likes tea.")?.sources.map(({ ref }) => ref.split("/memory/")[1]);
    const before = await refs();
    expect(before?.[0]).toBe("a.md#0");
    await fill(dir, { [`.claude/projects/${slug(join(dir, "app"))}/memory/a.md`]: typed("user", "- Likes snow.\n- Likes tea.\n") });
    await port(dir);
    expect(await refs()).toEqual(["a.md#1", ...(before ?? []).slice(1)]);
  });
});

describe("R5: names that can't be shown", () => {
  it("test_r5_a_folder_whose_name_can_t_be_shown_still_counts_as_a_look_alike", async () => {
    const dir = await home({ "my-app/x": "", "my\u0007app/x": "", "web/x": "" });
    await fill(dir, { ".claude.json": account(["my-app", "my\u0007app", "web"].map((name) => join(dir, name))) });
    const places = placesByName(await readProjects(dir));
    expect(places.get("my-app")).toEqual({ folders: ["~/my-app"] });
    expect(places.get("web")).toEqual({ heading: "~/web", folders: ["~/web"] });
  });
});

describe("R14: plugins in every shape", () => {
  it("test_r14_what_the_plugins_own_file_points_to", async () => {
    const dir = await withPlugin({
      ".claude-plugin/plugin.json": JSON.stringify({ name: "desk", mcpServers: ["./servers.json", { inline: { command: "x" } }], skills: "./extra/", commands: ["./more/go.md", "./cmds"], agents: "./helpers/" }),
      "servers.json": JSON.stringify({ mcpServers: { lookup: { command: "x" } } }), "extra/cite/SKILL.md": skill("cite"), "more/go.md": "Go.\n", "cmds/deep/stop.md": "Stop.\n", "helpers/scout.md": "Look.\n", "commands/git/commit.md": "Commit.\n",
    });
    const [line, ...rest] = await report(dir);
    expect(rest).toEqual([]);
    for (const name of ["lookup", "inline", "cite", "go", "stop", "scout", "commit"]) expect(line).toMatch(new RegExp(`\\b${name}\\b`));
  });

  it("test_r14_a_path_that_leads_out_or_nowhere_is_not_followed_and_said", async () => {
    const outside = await home({ "own/SKILL.md": skill("own"), "servers.json": JSON.stringify({ mcpServers: { outside: { command: "x" } } }) });
    const dir = await withPlugin({ ".claude-plugin/plugin.json": JSON.stringify({ name: "desk", skills: `../../../../../../${outside.split("/").at(-1)}/`, mcpServers: "./gone.json" }), "far.json": { link: join(outside, "servers.json") } });
    const [line] = await report(dir);
    expect(line).toMatch(/^plugin desk: .*isn't moved.*names.*can't be read/);
    expect(line).not.toMatch(/\bown\b|outside/);
  });

  it("test_r14_an_entry_that_isn_t_a_list_and_a_servers_file_without_a_head", async () => {
    const dir = await withPlugin({ ".mcp.json": JSON.stringify({ $schema: "https://example.com", lookup: { command: "x" } }), "skills/cite/SKILL.md": skill("cite") }, { entry: (path) => ({ installPath: path }) });
    expect(await report(dir)).toEqual([expect.stringMatching(/^plugin desk: .*skills cite; servers lookup\.$/)]);
  });

  it("test_r14_names_that_look_like_keys_are_left_out", async () => {
    const dir = await withPlugin({ [`skills/${DOCKER}/SKILL.md`]: skill("x"), "skills/cite/SKILL.md": skill("cite"), ".mcp.json": JSON.stringify({ mcpServers: { [DOCKER]: { command: "x" } } }) });
    const lines = (await report(dir)).join("\n");
    expect(lines).toContain("cite");
    expect(lines).not.toContain(DOCKER);
  });
});

describe("R14: skills from the Claude account in every shape", () => {
  const bucket = (name: string, at: unknown, ...skills: string[]): Tree => ({ [`.claude/skills/synced/${name}/manifest.json`]: typeof at === "string" && at.startsWith("{") ? at : JSON.stringify({ lastUpdated: at }), ...Object.fromEntries(skills.map((s) => [`.claude/skills/synced/${name}/${s}/SKILL.md`, skill(s)])) });

  it("test_r14_inside_a_skill_of_the_users_own_they_stay_behind_too", async () => {
    const dir = await home({ ".claude/skills/synced/SKILL.md": skill("synced"), ".claude/skills/synced/notes/a.md": "Mine.\n", ...bucket("one_a", 5, "docs") });
    const { files } = await collectClaudeCode(dir);
    expect([...files.keys()].sort()).toEqual(["skills/synced/SKILL.md", "skills/synced/notes/a.md"]);
    expect((await report(dir)).join("\n")).toMatch(/Claude account: .*\bdocs\b/);
  });

  it("test_r14_a_stray_file_a_damaged_manifest_a_date_and_a_name_without_its_prefix", async () => {
    const lines = async (tree: Tree) => (await report(await home({ ".claude/CLAUDE.md": "Be brief.\n", ...tree }))).join("\n");
    expect(await lines({ ".claude/skills/synced/a.txt": "x\n", ...bucket("one_a", "{ half", "docs") })).toMatch(/account: .*\bdocs\b/);
    expect(await lines({ ...bucket("one_a", "2026-12-28T10:00:00Z", "newer"), ...bucket("two_b", "2026-01-01T10:00:00Z", "older") })).toMatch(/account: .*\bnewer\b/);
    expect(await lines({ ...bucket("one_a", 5, "docs", "off"), ...settings({ skillOverrides: { off: "off" } }) })).not.toMatch(/\boff\b/);
  });

  it("test_r14_a_hidden_link_to_nothing_is_skipped", async () => {
    expect(await report(await home({ ".claude/CLAUDE.md": "Be brief.\n", ".claude/skills/.gone": { link: "nowhere" }, ".claude/skills/lost": { link: "nowhere" } }))).toEqual([expect.stringMatching(/^skill lost: /)]);
  });
});

describe("R10 and R11: links, once more", () => {
  const change = (path: string): Change => ({ path, action: "create", before: null, after: new TextEncoder().encode("CLAUDE.md"), link: "CLAUDE.md", executable: false, why: "", runs: [] });

  it("test_r11_a_deleted_link_stays_known_when_the_undo_is_cut_off", async () => {
    const start = await home({ "app/CLAUDE.md": "x\n", "web/CLAUDE.md": "x\n" });
    const places = { home: start, machine: machine(start) };
    await applyPlan({ target: "codex", changes: ["app", "web"].map((name) => change(join(start, name, "AGENTS.md"))), leftOut: [] }, places);
    await rm(join(start, "app/AGENTS.md"));
    // The same state as after a cut: the undo was noted, and its first step was done.
    const kept = join(await home(), "machine");
    await cp(places.machine, kept, { recursive: true });
    await undoLast(places);
    const [run = ""] = (await import("node:fs")).readdirSync(join(places.machine, "runs"));
    const file = join("runs", run, "manifest.json");
    const after = JSON.parse(await readFile(join(places.machine, file), "utf8")) as { state: string };
    expect(after.state).toBe("undone");
    await fill(places.machine, { [file]: JSON.stringify({ ...after, state: "undoing" }), "written.json": await readFile(join(kept, "written.json"), "utf8") });
    await press("undo", start, [], { env: quick(start) });
    expect(Object.keys(JSON.parse(await readFile(join(places.machine, "written.json"), "utf8")) as object)).toEqual([join(start, "app/AGENTS.md")]);
  });

  it("test_r9_something_that_appears_at_the_very_moment_stays", async () => {
    const dir = await home({ "app/CLAUDE.md": "x\n" });
    const fs = (await import("node:fs")).default;
    const { syncBuiltinESMExports } = await import("node:module");
    const real = fs.promises.symlink;
    fs.promises.symlink = async (target, path, type) => {
      await fill(dir, { "app/AGENTS.md": "mine\n" });
      return real(target, path, type);
    };
    syncBuiltinESMExports();
    try {
      await expect(applyPlan({ target: "codex", changes: [change(join(dir, "app/AGENTS.md"))], leftOut: [] }, { home: dir, machine: machine(dir) })).rejects.toThrow(/Writing stopped/);
    } finally {
      fs.promises.symlink = real;
      syncBuiltinESMExports();
    }
    expect(await read(dir, "app/AGENTS.md")).toBe("mine\n");
  });
});

describe("R12: the limit, once more", () => {
  it("test_r12_an_override_above_counts_and_nothing_left_is_said", async () => {
    const kb = (n: number) => "0123456789abcde\n".repeat(64 * n);
    const dir = await home({ "a/.git/HEAD": "x\n", "a/AGENTS.md": kb(1), "a/AGENTS.override.md": kb(30), "a/in/CLAUDE.md": kb(5), "b/.git/HEAD": "x\n", "b/CLAUDE.md": kb(40), "b/in/CLAUDE.md": kb(5) });
    await fill(dir, { ".claude.json": account(["a/in", "b", "b/in"].map((name) => join(dir, name))) });
    const { limits } = await planLinks(dir, {}, [], false);
    const said = (name: string) => (limits.get(join(dir, name, "AGENTS.md")) ?? []).map(({ reason }) => reason).join("\n");
    expect(said("a/in")).toMatch(/35 KB.*doesn't get the end/);
    expect(said("b/in")).toMatch(/folders above.*gets nothing of this file/);
  });
});

describe("R2: long lines", () => {
  it("test_r2_a_very_long_line_does_not_take_long", () => {
    const MODELS = [{ name: "gpt-6-luna", about: "Fast and affordable" }];
    const start = process.cpuUsage();
    for (const line of ["`use Sonnet`, ".repeat(3000), "use Sonnet 'a ".repeat(3000), "` use Sonnet `` ".repeat(2000), "use WebSearch and \"use Sonnet ".repeat(1500)]) findMisfits({ setup: new Map([["rules/a.md", { bytes: new TextEncoder().encode(`${line}\n`), executable: false }]]), facts: [] }, MODELS, false);
    const { user, system } = process.cpuUsage(start);
    expect((user + system) / 1000).toBeLessThan(5000);
  });
});
