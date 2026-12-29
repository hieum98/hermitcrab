import { parse } from "smol-toml";
import { describe, expect, it } from "vitest";
import type { Plan, Setup } from "../../src/core/types.ts";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { codexHome, home, ordinary, sha, text, type Tree } from "../helpers/homes.ts";

const change = (plan: Plan, path: string) => plan.changes.find((c) => c.path === path);
async function both(claude: Tree, codex: Tree): Promise<{ plan: Plan; dir: string; setup: Setup }> {
  const setup = await collectClaudeCode(await home(claude));
  const dir = await home(codex);
  return { setup, dir, plan: await planCodex(setup, dir) };
}

describe("claude-code-to-codex, R6: a plan for Codex", () => {
  it("test_r6_lists_every_change_without_writing", async () => {
    const { plan } = await both(ordinary, {});
    expect(plan.changes.map((c) => [c.action, c.path]).sort()).toEqual([
      ["create", ".agents/skills/fix/SKILL.md"],
      ["create", ".agents/skills/review/SKILL.md"],
      ["create", ".agents/skills/review/scripts/run.sh"],
      ["create", ".codex/AGENTS.md"],
      ["create", ".codex/agents/tester.toml"],
      ["create", ".codex/config.toml"],
    ]);
    expect(change(plan, ".agents/skills/review/scripts/run.sh")?.executable).toBe(true);
    expect(plan.changes.every((c) => c.before === null && c.why.length > 0)).toBe(true);
  });

  it("test_r6_all_instructions_arrive_once_in_order", async () => {
    const { plan } = await both(ordinary, {});
    const agents = text(change(plan, ".codex/AGENTS.md")?.after);
    const order = ["Give the reason first. Ask claude to keep it short.", "Run the type checker before the tests.", "Prefer small commits."].map((s) => agents.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(agents.match(/Prefer small commits\./g)).toHaveLength(1);
  });

  it("test_r6_shows_hashes_and_commands", async () => {
    const { plan } = await both(ordinary, codexHome);
    const config = change(plan, ".codex/config.toml");
    expect(config?.action).toBe("update");
    expect(config?.before).toBe(sha(codexHome[".codex/config.toml"] as string));
    expect(config?.runs).toEqual(["npx -y files-mcp"]);
    expect(change(plan, ".agents/skills/review/scripts/run.sh")?.runs).toEqual([".agents/skills/review/scripts/run.sh"]);
  });
});

describe("claude-code-to-codex, R7: the user's own Codex content", () => {
  it("test_r7_every_line_is_still_there_on_the_first_run", async () => {
    const { plan } = await both(ordinary, codexHome);
    for (const path of [".codex/AGENTS.md", ".codex/config.toml"]) {
      const after = text(change(plan, path)?.after);
      expect(after.startsWith(codexHome[path] as string)).toBe(true);
    }
    expect(plan.changes.some((c) => c.path.startsWith(".agents/skills/mine"))).toBe(false);
    const config = parse(text(change(plan, ".codex/config.toml")?.after)) as any;
    expect(config.model).toBe("gpt-6");
    expect(Object.keys(config.mcp_servers).sort()).toEqual(["files", "mine"]);
  });

  it("test_r7_a_server_of_the_same_name_stays_and_is_reported", async () => {
    const { plan } = await both(ordinary, { ".codex/config.toml": '[mcp_servers.files]\ncommand = "other"\n' });
    expect(change(plan, ".codex/config.toml")).toBeUndefined();
    expect(plan.leftOut.some((l) => l.item.includes("files") && /already/.test(l.reason))).toBe(true);
    expect(plan.changes.length).toBeGreaterThan(0);
  });

  it("test_r7_a_skill_of_the_same_name_stays_whole_and_is_reported", async () => {
    const { plan } = await both(ordinary, { ".agents/skills/review/SKILL.md": "---\nname: review\ndescription: mine\n---\nMine.\n" });
    expect(plan.changes.some((c) => c.path.startsWith(".agents/skills/review/"))).toBe(false);
    expect(plan.leftOut.some((l) => l.item.includes("review") && /already/.test(l.reason))).toBe(true);
  });

  it("test_r7_a_subagent_of_the_same_name_stays_and_is_reported", async () => {
    const { plan } = await both(ordinary, { ".codex/agents/tester.toml": 'name = "tester"\n' });
    expect(change(plan, ".codex/agents/tester.toml")).toBeUndefined();
    expect(plan.leftOut.some((l) => l.item.includes("tester") && /already/.test(l.reason))).toBe(true);
  });

  it("test_r7_a_file_that_hides_agents_md_is_reported", async () => {
    const { plan } = await both(ordinary, { ".codex/AGENTS.override.md": "Only this.\n" });
    expect(plan.leftOut.some((l) => l.item.includes("AGENTS.override.md"))).toBe(true);
  });

  it.each([
    ["broken", "model = = 3\n"],
    ["inline servers", 'mcp_servers = { mine = { command = "m" } }\n'],
  ])("test_r7_config_with_%s_is_not_touched", async (_name, config) => {
    const { plan } = await both(ordinary, { ".codex/config.toml": config });
    expect(change(plan, ".codex/config.toml")).toBeUndefined();
    expect(plan.leftOut.some((l) => l.item.includes("config.toml"))).toBe(true);
    expect(plan.changes.length).toBeGreaterThan(0);
  });
});
