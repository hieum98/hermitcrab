import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { applyPlan, codexHome, home, KEY, ordinary } from "../helpers/homes.ts";
import { codex, whatCodexSees } from "../helpers/real-codex.ts";

describe("claude-code-to-codex, R15: the real Codex program accepts the result", () => {
  it("test_r15_lists_every_planned_server", async () => {
    const from = await home({
      ...ordinary,
      ".claude.json": JSON.stringify({ mcpServers: {
        files: { command: "npx", args: ["-y", "files-mcp"] },
        gh: { command: "gh-mcp", env: { GITHUB_TOKEN: KEY } },
        remote: { type: "http", url: "https://example.com/mcp", headers: { Authorization: `Bearer ${KEY}`, "X-Team": KEY } },
      } }),
    });
    const to = await home(codexHome);
    await applyPlan(await planCodex(await collectClaudeCode(from), to), to);
    const listed = JSON.parse(await codex(to, ["mcp", "list", "--json"])) as { name: string; transport: Record<string, unknown> }[];
    expect(listed.map((s) => s.name).sort()).toEqual(["files", "gh", "mine", "remote"]);
    expect(listed.find((s) => s.name === "gh")?.transport.env_vars).toEqual(["GITHUB_TOKEN"]);
    const remote = listed.find((s) => s.name === "remote")?.transport;
    expect(remote?.bearer_token_env_var).toBe("REMOTE_AUTHORIZATION");
    expect(remote?.env_http_headers).toEqual({ "X-Team": "REMOTE_X_TEAM" });
  });

  it("test_r15_shows_the_model_all_instructions_once_and_every_skill", async () => {
    const to = await home(codexHome);
    await applyPlan(await planCodex(await collectClaudeCode(await home(ordinary)), to), to);
    const seen = await whatCodexSees(to);
    for (const line of ["Always answer in French.", "Give the reason first. Ask claude to keep it short.", "Run the type checker before the tests.", "Prefer small commits."]) {
      expect(seen.split(line)).toHaveLength(2);
    }
    for (const skill of ["mine", "review", "fix"]) expect(seen).toContain(`- ${skill}: `);
  });
});
