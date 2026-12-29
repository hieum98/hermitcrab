import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Setup } from "../../src/core/types.ts";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { home, KEY, KEY2, text } from "../helpers/homes.ts";

const claude = (mcpServers: unknown) => home({ ".claude.json": JSON.stringify({ mcpServers }) });
const everything = (setup: Setup) => [...setup.files.entries()].map(([k, f]) => k + text(f.bytes)).join("\n") + JSON.stringify([setup.keys, setup.leftOut]);
const servers = (setup: Setup) => JSON.parse(text(setup.files.get("mcp.jsonc")?.bytes) || "{}").mcpServers ?? {};

describe("claude-code-to-codex, R4: key values never leave", () => {
  it("test_r4_env_value_becomes_a_name", async () => {
    const setup = await collectClaudeCode(await claude({ gh: { command: "npx", args: ["gh-mcp"], env: { GITHUB_TOKEN: KEY } } }));
    expect(servers(setup).gh?.env).toEqual({ GITHUB_TOKEN: "${GITHUB_TOKEN}" });
    expect(setup.keys).toEqual([{ name: "GITHUB_TOKEN", usedBy: "gh" }]);
    expect(everything(setup)).not.toContain(KEY);
  });

  it("test_r4_header_value_becomes_a_name", async () => {
    const setup = await collectClaudeCode(await claude({ remote: { type: "http", url: "https://example.com/mcp", headers: { Authorization: `Bearer ${KEY}`, "X-Team": KEY2 } } }));
    expect(servers(setup).remote?.headers).toEqual({ Authorization: "Bearer ${REMOTE_AUTHORIZATION}", "X-Team": "${REMOTE_X_TEAM}" });
    expect(setup.keys.map((k) => k.name).sort()).toEqual(["REMOTE_AUTHORIZATION", "REMOTE_X_TEAM"]);
    expect(everything(setup)).not.toMatch(/MADEUP/i);
  });

  it("test_r4_same_name_with_different_values_stays_apart", async () => {
    const setup = await collectClaudeCode(await claude({
      a: { command: "a", env: { TOKEN: KEY } }, b: { command: "b", env: { TOKEN: KEY2 } }, c: { command: "c", env: { TOKEN: KEY } },
    }));
    expect([servers(setup).a, servers(setup).b, servers(setup).c].map((s) => s?.env?.TOKEN)).toEqual(["${TOKEN}", "${TOKEN_2}", "${TOKEN}"]);
  });

  it("test_r4_existing_reference_is_kept", async () => {
    const setup = await collectClaudeCode(await claude({ a: { command: "a", env: { TOKEN: "${MY_TOKEN}" } } }));
    expect(servers(setup).a?.env?.TOKEN).toBe("${MY_TOKEN}");
    expect(setup.keys).toEqual([{ name: "MY_TOKEN", usedBy: "a" }]);
  });

  it.each([
    ["argument", { command: "x", args: ["--api-key", KEY2] }],
    ["argument with equals", { command: "x", args: [`--token=${KEY}`] }],
    ["address", { type: "http", url: `https://example.com/mcp?key=${KEY2}` }],
    ["name in address", { type: "http", url: `https://user:${KEY}@example.com/mcp` }],
  ])("test_r4_key_in_%s_holds_the_server_back", async (_where, server) => {
    const setup = await collectClaudeCode(await claude({ risky: server, fine: { command: "fine" } }));
    expect(Object.keys(servers(setup))).toEqual(["fine"]);
    expect(setup.leftOut.some((l) => l.item.includes("risky") && /key/i.test(l.reason))).toBe(true);
    expect(everything(setup)).not.toMatch(/MADEUP/i);
  });

  it("test_r4_property_no_planted_value_ever_shows", async () => {
    const secret = fc.stringMatching(/^[A-Za-z0-9+/=_-]{12,40}$/).map((s) => `PLANT${s}PLANT`);
    const place = fc.constantFrom("env", "header", "bearer", "arg", "url");
    await fc.assert(fc.asyncProperty(fc.array(fc.tuple(place, secret), { minLength: 1, maxLength: 4 }), async (plants) => {
      const mcp = Object.fromEntries(plants.map(([where, value], i) => [`s${i}`, {
        env: { command: "c", env: { ["K" + i]: value } },
        header: { type: "http", url: "https://example.com/m", headers: { "X-Key": value } },
        bearer: { type: "http", url: "https://example.com/m", headers: { Authorization: `Bearer ${value}` } },
        arg: { command: "c", args: [`--secret=${value}`] },
        url: { type: "http", url: `https://example.com/m?token=${encodeURIComponent(value)}` },
      }[where]]));
      const dir = await claude(mcp);
      const setup = await collectClaudeCode(dir);
      const plan = await planCodex(setup, dir);
      const out = everything(setup) + JSON.stringify(plan.leftOut) + plan.changes.map((c) => text(c.after) + c.why + c.runs.join()).join();
      expect(setup.keys.length + setup.leftOut.length).toBe(plants.length);
      expect(out).not.toContain("PLANT");
    }), { numRuns: 12, seed: 11 });
  });
});
