import { parse } from "smol-toml";
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { home, KEY, text } from "../helpers/homes.ts";

async function codexServers(mcpServers: unknown) {
  const setup = await collectClaudeCode(await home({ ".claude.json": JSON.stringify({ mcpServers }) }));
  const plan = await planCodex(setup, await home());
  const config = plan.changes.find((c) => c.path === ".codex/config.toml");
  return { plan, servers: (config ? (parse(text(config.after)) as any).mcp_servers : {}) as Record<string, any> };
}

describe("claude-code-to-codex, R10: servers in a form Codex reads", () => {
  it("test_r10_local_server_forwards_the_variable_by_name", async () => {
    const { servers } = await codexServers({ gh: { command: "npx", args: ["-y", "gh-mcp"], env: { GITHUB_TOKEN: KEY } } });
    expect(servers.gh).toEqual({ command: "npx", args: ["-y", "gh-mcp"], env_vars: ["GITHUB_TOKEN"] });
  });

  it("test_r10_bearer_header_becomes_a_variable_name", async () => {
    const { servers } = await codexServers({ remote: { type: "http", url: "https://example.com/mcp", headers: { Authorization: `Bearer ${KEY}` } } });
    expect(servers.remote?.url).toBe("https://example.com/mcp");
    expect(servers.remote?.bearer_token_env_var).toBe("REMOTE_AUTHORIZATION");
    expect(servers.remote?.http_headers ?? {}).toEqual({});
  });

  it("test_r10_sse_server_is_left_out", async () => {
    const { plan, servers } = await codexServers({ old: { type: "sse", url: "https://example.com/sse" }, ok: { command: "ok" } });
    expect(Object.keys(servers)).toEqual(["ok"]);
    expect(plan.leftOut.some((l) => l.item.includes("old") && /SSE/.test(l.reason))).toBe(true);
  });

  it.each([
    ["address", { type: "http", url: "https://${HOST}/mcp" }],
    ["arguments", { command: "run", args: ["--dir", "${HOME}/x"] }],
    ["command", { command: "${BIN}/run" }],
  ])("test_r10_reference_in_%s_is_left_out", async (_where, server) => {
    const { plan, servers } = await codexServers({ odd: server, ok: { command: "ok" } });
    expect(Object.keys(servers)).toEqual(["ok"]);
    expect(plan.leftOut.some((l) => l.item.includes("odd"))).toBe(true);
  });

  it("test_r10_what_cannot_be_a_server_is_reported", async () => {
    const { plan, servers } = await codexServers({ empty: {}, words: "npx thing", odd: { type: "http", url: "https://example.com", headers: { Authorization: "Basic ${LOGIN}" } }, ok: { command: "ok" } });
    expect(Object.keys(servers)).toEqual(["odd", "ok"]);
    expect(servers.odd?.env_http_headers).toEqual({ Authorization: "ODD_AUTHORIZATION" });
    expect(plan.leftOut.map((l) => l.item).sort()).toEqual(["server empty", "server words"]);
  });

  it("test_r10_settings_codex_lacks_are_reported", async () => {
    const { plan, servers } = await codexServers({ a: { command: "a", headersHelper: "x", timeout: 5 } });
    expect(servers.a).toEqual({ command: "a" });
    expect(plan.leftOut.some((l) => l.item.includes("a") && /headersHelper, timeout/.test(l.reason))).toBe(true);
  });

  it("test_r10_variable_under_another_name_is_reported", async () => {
    const { plan, servers } = await codexServers({ a: { command: "a", env: { TOKEN: "${MY_TOKEN}" } }, ok: { command: "ok" } });
    expect(Object.keys(servers)).toEqual(["ok"]);
    expect(plan.leftOut.some((l) => l.item.includes("a") && l.reason.includes("MY_TOKEN"))).toBe(true);
  });
});
