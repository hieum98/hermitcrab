// Servers, one at a time.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { localStore } from "../../src/stores/local.ts";
import { crab, PORT, saved } from "../helpers/cli.ts";
import { codexHome, fill, home, KEY } from "../helpers/homes.ts";

const servers = (list: object) => ({ ".claude.json": JSON.stringify({ mcpServers: list }) });

describe("claude-code-to-codex, I5: one server at a time", () => {
  const servers = (list: object) => ({ ".claude.json": JSON.stringify({ mcpServers: list }) });
  const gh = { command: "npx", args: ["-y", "gh-mcp"] };
  const other = { command: "other", env: { OTHER_TOKEN: "x" } };
  const names = async (dir: string) => Object.keys((JSON.parse(new TextDecoder().decode((await saved(dir)).setup.get("mcp.jsonc")?.bytes)) as { mcpServers: object }).mcpServers).sort();

  it("test_r32_a_server_that_now_holds_a_key_is_not_taken_for_removed", async () => {
    const dir = await home({ ...codexHome, ...servers({ gh, other }) });
    await crab(PORT, dir);
    await fill(dir, servers({ gh: { ...gh, args: [...gh.args, "--token", KEY] }, other }));
    const got = await crab(PORT, dir, []);
    expect(got.asked).toEqual([]);
    expect(await names(dir)).toEqual(["gh", "other"]);
    expect(await readFile(join(dir, ".codex/config.toml"), "utf8")).toContain("gh-mcp");
  });

  it("test_r27_a_removed_server_is_asked_about_by_name", async () => {
    for (const [key, left] of [["k", ["gh", "other"]], ["e", ["gh"]]] as const) {
      const dir = await home(servers({ gh, other }));
      await crab("push", dir);
      await fill(dir, servers({ gh: { command: "gh2" } }));
      const got = await crab("push", dir, [[/Removed on this computer/, key], [/save all/, "a"]]);
      expect(got.said).toMatch(/server other/);
      expect(got.said).toMatch(/server gh/);
      expect(await names(dir)).toEqual(left);
      expect((await saved(dir)).keys.map((k) => k.name)).toEqual(key === "k" ? ["OTHER_TOKEN"] : []);
      expect((await crab("push", dir, [])).asked).toEqual([]);
    }
  });
});

describe("claude-code-to-codex, J1, J8: servers", () => {
  it("test_r27_a_broken_servers_file_removes_nothing", async () => {
    const dir = await home({ ...codexHome, ".claude/rules/a.md": "A.\n", ...servers({ gh: { command: "gh-mcp" } }) });
    await crab(PORT, dir);
    await fill(dir, { ".claude.json": '{"mcpServers": {' });
    const got = await crab(PORT, dir, []);
    expect(got.asked).toEqual([]);
    expect(got.said).not.toMatch(/Removed on this computer/);
    expect(await readFile(join(dir, ".codex/config.toml"), "utf8")).toContain("gh-mcp");
  });

  it("test_r20_two_computers_that_each_add_a_server_keep_both", async () => {
    const folder = localStore(await home());
    const setup = (...names: string[]) => ({ setup: new Map([["mcp.jsonc", { bytes: new TextEncoder().encode(`${JSON.stringify({ mcpServers: Object.fromEntries(names.map((n) => [n, { command: n }])) }, null, 2)}\n`), executable: false }]]), keys: [], facts: [] });
    const base = await folder.write(setup("base"), { general: [], personal: [] });
    await folder.write(setup("base", "one"), base);
    await folder.write(setup("base", "two"), base);
    const got = await folder.read();
    expect(got.clashes).toEqual([]);
    expect(Object.keys((JSON.parse(new TextDecoder().decode(got.setup.get("mcp.jsonc")?.bytes)) as { mcpServers: object }).mcpServers)).toEqual(["base", "one", "two"]);
  });
});
