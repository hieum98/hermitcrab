// Plugins and account skills in every shape.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { fill, home, type Tree } from "../helpers/homes.ts";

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

describe("real-setup, R14: plugins in every shape", () => {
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

describe("real-setup, R14: skills from the Claude account in every shape", () => {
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
