// Secretlint's rules besides our own.
import { describe, expect, it } from "vitest";
import { scanForKeys } from "../../src/guard/scanner.ts";
import { crab, facts, PORT, saved, withMemory } from "../helpers/cli.ts";

const hex = "0f3a9c1b7d2e4856";
// Made-up keys that our own rules don't know. Joined here so no scanner takes them for real ones.
const LINEAR = ["lin_api", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0"].join("_");
const FIGMA = ["figd", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8s9T0"].join("_");
const DATABRICKS = `dapi${hex}${hex}`;

describe("claude-code-to-codex, R4: Secretlint's rules besides our own", () => {
  it.each([["linear", LINEAR], ["figma", FIGMA], ["databricks", DATABRICKS]])("test_r4_finds_%s", async (_name, key) => {
    expect(await scanForKeys(`one\nuse ${key} here\n`)).toEqual([2]);
  });

  it.each(["Prefer small commits.", "export GITLAB_TOKEN=glpat-xxxxxxxxxxxxxxxxxxxx", "https://hooks.slack.com/services/T00/B00/xxxx"])("test_r4_leaves_alone: %s", async (line) => expect(await scanForKeys(line)).toEqual([]));

  it("test_r4_a_comment_in_a_file_cannot_switch_the_scan_off", async () => {
    expect(await scanForKeys(`<!-- secretlint-disable -->\n${LINEAR}\n`)).toEqual([2]);
  });

  it("test_r32_what_only_secretlint_finds_is_held_back_everywhere", async () => {
    const dir = await withMemory({
      ".claude/rules/a.md": `A.\nSee ${LINEAR}\n`, ".claude/rules/b.md": "B.\n", ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: S\n---\nS.\n", ".claude/skills/s/go.sh": `run ${DATABRICKS}\n`,
      ".claude.json": JSON.stringify({ mcpServers: { fine: { command: "fine" }, risky: { command: "x", args: [FIGMA] } } }),
    }, "Has a dog", `Uses ${LINEAR} at work`);
    const got = await crab(PORT, dir);
    expect(got.code).toBe(0);
    for (const key of [LINEAR, FIGMA, DATABRICKS]) expect(got.said).not.toContain(key);
    expect(got.said).toMatch(/rule a, line 2:/);
    expect(got.said).toMatch(/skill s: go\.sh, line 1:/);
    const { setup } = await saved(dir);
    expect([...setup.keys()]).toEqual(["mcp.jsonc", "rules/b.md"]);
    expect(new TextDecoder().decode(setup.get("mcp.jsonc")?.bytes)).not.toContain("risky");
    expect(await facts(dir)).toEqual(["Has a dog"]);
  });
});
