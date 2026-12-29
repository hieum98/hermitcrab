// More places in server settings where a key can stand.
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { home, text } from "../helpers/homes.ts";

const secret = ["Zm9vOmJhcjE", "yMzQ1Njc4"].join("");
const hex = "0f3a9c".repeat(6).slice(0, 32);

describe("claude-code-to-codex, F1: keys in server settings", () => {
  it.each([
    ["a header after a flag", { command: "npx", args: ["mcp-remote", "https://example.com", "--header", `Authorization: Basic ${secret}`] }],
    ["a header in one word", { command: "npx", args: ["mcp-remote", `--header=X-Api:${secret}`] }],
    ["a short password", { command: "x", args: ["--password", "hunter2"] }],
    ["a pass flag", { command: "x", args: ["--pass", "correcthorse"] }],
    ["a shell line", { command: "sh", args: ["-c", `PAT=${secret} run`] }],
    ["a signed address", { type: "http", url: `https://example.com/m?sv=1&sig=${secret}` }],
    ["a code in an address", { type: "http", url: "https://example.com/m?code=abcdefgh" }],
    ["a hex key as an argument", { command: "x", args: [hex] }],
    ["a hex key in an address", { type: "http", url: `https://example.com/s/${hex}/mcp` }],
    ["an id in an address", { type: "http", url: "https://example.com/s/274af322-7884-4282-bd52-fc6ead5b5ec3/mcp" }],
  ])("test_r4_%s_holds_the_server_back", async (_what, server) => {
    const setup = await collectClaudeCode(await home({ ".claude.json": JSON.stringify({ mcpServers: { risky: server } }) }));
    expect(setup.files.size).toBe(0);
    expect(setup.leftOut.map((l) => l.item)).toEqual(["server risky"]);
    expect(JSON.stringify(setup.leftOut)).not.toMatch(/Zm9v|hunter2|horse|0f3a|274af|abcdefgh/);
  });

  it("test_r4_ordinary_servers_are_not_held_back", async () => {
    const ok = {
      a: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem@2026.1.14", "/home/me/Projects/My-App-2026"] },
      b: { command: "uvx", args: ["--from", "git+https://github.com/some-org/some-mcp-server", "some-mcp", "--port", "8080", "--keyboard", "us"] },
      c: { type: "http", url: "https://mcp.example.com/v1/mcp?region=us-east-1&team=design" },
      d: { command: "docker", args: ["run", "-i", "--rm", "-e", "GITHUB_TOKEN", "ghcr.io/github/github-mcp-server"] },
    };
    const setup = await collectClaudeCode(await home({ ".claude.json": JSON.stringify({ mcpServers: ok }) }));
    expect(setup.leftOut).toEqual([]);
    expect(Object.keys(JSON.parse(text(setup.files.get("mcp.jsonc")?.bytes)).mcpServers)).toEqual(["a", "b", "c", "d"]);
  });
});
