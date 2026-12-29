// Shapes of keys.
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { home } from "../helpers/homes.ts";

describe("claude-code-to-codex, G15: more shapes of keys", () => {
  it.each([
    ["a user and password", { command: "curl", args: ["-u", "admin:hunter2x", "https://example.com"] }],
    ["a key as the user name", { command: "x", args: [`https://${"abcdef" + "123456789"}@example.com/x`] }],
    ["a connection line", { command: "x", args: ["Server=x;Password=hunter2"] }],
    ["a name with a colon", { command: "x", args: ["token:abc12"] }],
  ])("test_r4_%s_holds_the_server_back", async (_what, server) => {
    const setup = await collectClaudeCode(await home({ ".claude.json": JSON.stringify({ mcpServers: { risky: server } }) }));
    expect(setup.leftOut.map((l) => l.item)).toEqual(["server risky"]);
    expect(setup.files.size).toBe(0);
  });
});
