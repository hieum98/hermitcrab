import { describe, expect, it } from "vitest";
import { holdsKey } from "../../src/guard/keys.ts";
import { KEY, KEY2 } from "../helpers/homes.ts";

const random = ["q7Zr2Kx9", "Wm4Tb8Lp1", "Vc6Yn3Hd5Sg"].join("");

describe("claude-code-to-codex, R4: what counts as a key", () => {
  it.each([
    ["a known prefix", `use ${KEY} here`],
    ["another known prefix", KEY2],
    ["a named value", `api_key: ${"abcd1234".repeat(2)}`],
    ["a camel-case name", `"clientSecret": "${"abcd1234".repeat(2)}"`],
    ["a random string without a name", `my thing is ${random} ok`],
    ["a password in an address", ["postgres://me:", "hunter22", "@db/x"].join("")],
    ["a private key block", ["-----BEGIN RSA", "PRIVATE KEY-----"].join(" ")],
    ["a sign-in token", ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "abc"].join(".")],
  ])("test_r4_finds_%s", (_what, text) => expect(holdsKey(text)).toBe(true));

  it.each([
    "Run the type checker before the tests.",
    "Set GITHUB_TOKEN=${GITHUB_TOKEN} in your shell.",
    "token: <your token here>",
    "The key idea: python3.11 and node24 both work.",
    "auth python3.11 first",
    "monkey: banana1234",
    "commit 3f928ca58053d3ad0ac0ec741387d5ef39b1db74",
    "id 274af322-7884-5282-bd52-fc6ead5b5ec3",
    "see src/connectors/claude-code/collect.ts and docs/Setup-Guide-2026-Final-Version.md",
    "https://example.com/a/very/long/path/With-Capitals-And-2026-Numbers",
    "MAX_TOKENS=100000 and token_count: 12345678",
  ])("test_r4_leaves_alone: %s", (text) => expect(holdsKey(text)).toBe(false));

  it("test_r4_settings_are_held_to_a_stricter_rule_than_prose", () => {
    expect(holdsKey("run --password correcthorse", true)).toBe(true);
    expect(holdsKey("run --password correcthorse")).toBe(false);
    expect(holdsKey("npx -y @scope/some-mcp-server@1.2.3 --port 8080", true)).toBe(false);
  });
});
