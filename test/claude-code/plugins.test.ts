// What plugins and the Claude account bring is listed by name.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { fill, home, KEY, type Tree } from "../helpers/homes.ts";

const skill = (name: string) => `---\nname: ${name}\ndescription: d\n---\nDo it.\n`;
const settings = (more: Record<string, unknown>) => ({ ".claude/settings.json": JSON.stringify(more) });
/** The lines of the report, without the one about settings that only Claude Code has. */
const report = async (dir: string) => (await collectClaudeCode(dir)).leftOut.filter(({ item }) => item !== "settings.json").map(({ item, reason }) => `${item}: ${reason}`);
async function withPlugin(files: Tree, more: Record<string, unknown> = {}, enabled: Record<string, unknown> = { "desk@shop": true }): Promise<string> {
  const dir = await home({ ".claude/CLAUDE.md": "Be brief.\n", ...settings({ enabledPlugins: enabled, ...more }) });
  const at = ".claude/plugins/cache/shop/desk/1.0.0";
  await fill(dir, { ".claude/plugins/installed_plugins.json": JSON.stringify({ version: 2, plugins: { "desk@shop": [{ scope: "user", installPath: join(dir, at) }] } }), ...Object.fromEntries(Object.entries(files).map(([path, value]) => [`${at}/${path}`, value])) });
  return dir;
}
const SEVEN = ["cite", "compare", "council", "critique", "matrix", "note", "related"];
const seven = Object.fromEntries(SEVEN.map((name) => [`skills/${name}/SKILL.md`, skill(name)]));

describe("real-setup, R14: plugins", () => {
  it("test_r14_one_line_names_every_skill_and_server_of_a_plugin", async () => {
    const dir = await withPlugin({ ...seven, ".mcp.json": JSON.stringify({ mcpServers: { lookup: { command: "x", env: { TOKEN: KEY } } } }), "commands/go.md": "Go.\n", "agents/helper.md": "Help.\n", "skills/empty/readme.txt": "x" });
    const lines = await report(dir);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^plugin desk\b.*plugin.*isn't moved|^plugin desk\b.*isn't moved/);
    for (const name of [...SEVEN, "lookup", "go", "helper"]) expect(lines[0]).toMatch(new RegExp(`\\b${name}\\b`));
    expect(lines[0]).not.toMatch(/empty|TOKEN/);
    expect(lines.join("\n")).not.toContain(KEY);
  });

  it("test_r14_a_plugin_that_is_off_or_can_not_be_read", async () => {
    const dir = await withPlugin(seven, {}, { "desk@shop": false, "gone@shop": true, "list@shop": ["x"] });
    const lines = await report(dir);
    // A list means: on, but only in these versions.
    expect(lines).toEqual([expect.stringMatching(/^plugin gone\b.*isn't moved/), expect.stringMatching(/^plugin list\b.*isn't moved/)]);
    await fill(dir, { ".claude/plugins/installed_plugins.json": "{ half", ...settings({ enabledPlugins: { "desk@shop": true } }) });
    expect(await report(dir)).toEqual([expect.stringMatching(/^plugin desk\b.*isn't moved/)]);
  });

  it("test_r14_servers_named_in_the_plugins_own_file", async () => {
    const dir = await withPlugin({ ".claude-plugin/plugin.json": JSON.stringify({ name: "desk", mcpServers: { inner: { command: "x" } } }) });
    expect(await report(dir)).toEqual([expect.stringMatching(/^plugin desk\b.*\binner\b/)]);
  });
});

describe("real-setup, R14: skills from the Claude account", () => {
  const bucket = (name: string, at: number, ...skills: string[]): Tree => ({
    [`.claude/skills/synced/${name}/manifest.json`]: JSON.stringify({ lastUpdated: at, skills: [] }), [`.claude/skills/synced/${name}/.last-complete-round`]: "",
    ...Object.fromEntries(skills.map((s) => [`.claude/skills/synced/${name}/${s}/SKILL.md`, skill(s)])),
  });

  it("test_r14_lists_the_account_used_last_without_what_is_switched_off", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Be brief.\n", ...bucket("one_a", 5, "oldone"), ...bucket("two_b", 9, "docs", "widgets", "morning"), ...settings({ skillOverrides: { "anthropic-skills:docs": "off", "anthropic-skills:morning": "name-only" } }) });
    const lines = await report(dir);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/account.*aren't moved.*morning, widgets/);
    expect(lines[0]).not.toMatch(/docs|oldone|doesn't use it/);
    expect([...(await collectClaudeCode(dir)).files.keys()]).toEqual(["rules/CLAUDE.md"]);
  });

  it("test_r14_says_nothing_when_all_are_off_and_nothing_about_hidden_folders", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Be brief.\n", ...bucket("one_a", 5, "docs"), ".claude/skills/.trash/old/SKILL.md": skill("old"), ".claude/skills/.bucket/x.txt": "x", ...settings({ skillOverrides: { "anthropic-skills:docs": "off" } }) });
    expect(await report(dir)).toEqual([]);
    await fill(dir, { ".claude/skills/half/readme.txt": "x", ".claude/skills/mine/SKILL.md": skill("mine") });
    expect(await report(dir)).toEqual([expect.stringMatching(/^skill half: It has no SKILL\.md/)]);
    expect([...(await collectClaudeCode(dir)).files.keys()]).toContain("skills/mine/SKILL.md");
  });

  it("test_r14_a_skill_of_the_users_own_that_is_called_synced", async () => {
    const dir = await home({ ".claude/skills/synced/SKILL.md": skill("synced"), ".claude/skills/other/readme.txt": "x" });
    expect([...(await collectClaudeCode(dir)).files.keys()]).toEqual(["skills/synced/SKILL.md"]);
    expect(await report(dir)).toEqual([expect.stringMatching(/^skill other/)]);
    expect((await report(await home({ ".claude/skills/synced/a_b/manifest.json": "{ half", ".claude/skills/synced/a_b/docs/SKILL.md": skill("docs") })))).toEqual([expect.stringMatching(/account.*docs/)]);
  });
});

describe("real-setup, R14: a plugin's skills that skillOverrides switches off", () => {
  it("test_r14_a_plugins_skills_are_listed_even_when_switched_off", async () => {
    const dir = await home({ ".claude/settings.json": JSON.stringify({ enabledPlugins: { "desk@shop": true }, skillOverrides: { "desk:cite": "off", cite: "off" } }) });
    const at = ".claude/plugins/cache/shop/desk/1.0.0";
    await mkdir(join(dir, at), { recursive: true });
    await fill(dir, { [`${at}/skills/cite/SKILL.md`]: skill("cite"), ".claude/plugins/installed_plugins.json": JSON.stringify({ version: 2, plugins: { "desk@shop": [{ installPath: join(dir, at) }] } }) });
    expect((await collectClaudeCode(dir)).leftOut.find(({ item }) => item === "plugin desk")?.reason).toMatch(/skills cite\./);
  });
});
