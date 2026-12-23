// Tests for what the fresh review of milestone 1 found. Named by requirement and flag.
import * as fc from "fast-check";
import { symlink, writeFile, readFile, chmod } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "smol-toml";
import { describe, expect, it } from "vitest";
import type { Plan, Written } from "../../src/core/types.ts";
import { readChatGPTExport } from "../../src/connectors/chatgpt/zip.ts";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { applyPlan, codexHome, fill, home, ordinary, text, type Tree } from "./homes.ts";
import { codex } from "./real-codex.ts";

const plan = async (from: string, to: string, written: Written = {}) => planCodex(await collectClaudeCode(from), to, written);
const change = (p: Plan, path: string) => p.changes.find((c) => c.path === path);
const items = (p: Plan) => p.leftOut.map((l) => l.item);
async function start(claude: Tree, codexTree: Tree = {}) {
  const from = await home(claude);
  const to = await home(codexTree);
  return { from, to, written: await applyPlan(await plan(from, to), to) };
}
const secret = ["Zm9vOmJhcjE", "yMzQ1Njc4"].join("");
const hex = "0f3a9c".repeat(6).slice(0, 32);

describe("F1: keys in server settings", () => {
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

describe("F2: what can't be read is never removed", () => {
  it.each([
    ["servers", { ".claude.json": '{"mcpServers": {' }, /\.claude\.json/],
    ["a subagent", { ".claude/agents/tester.md": "---\nname: tes" }, /tester/],
  ])("test_r9_%s", async (_what, broken, item) => {
    const { from, to, written } = await start(ordinary, codexHome);
    await fill(from, broken);
    const p = await plan(from, to, written);
    expect(p.changes).toEqual([]);
    expect(items(p).some((i) => item.test(i))).toBe(true);
  });

  it("test_r9_a_rule_that_is_not_text", async () => {
    const { from, to, written } = await start(ordinary, codexHome);
    await writeFile(join(from, ".claude/rules/git.md"), Buffer.from([0xff, 0xfe, 0x00, 0xd8]));
    const p = await plan(from, to, written);
    expect(p.changes).toEqual([]);
    expect(items(p).some((i) => i.includes("git"))).toBe(true);
  });

  it("test_r9_a_skills_folder_that_is_gone_is_a_removal_but_a_broken_one_is_not", async () => {
    const { from, to, written } = await start({ ".claude/skills/a/SKILL.md": "---\nname: a\ndescription: d\n---\nA.\n" });
    const elsewhere = await home({ ".claude/skills": "not a folder" });
    const broken = await plan(elsewhere, to, written);
    expect(broken.changes).toEqual([]);
    expect(broken.leftOut.length).toBeGreaterThan(0);
    const gone = await plan(await home(), to, written);
    expect(gone.changes.map((c) => c.action)).toEqual(["delete"]);
    expect(from).toBeTruthy();
  });
});

describe("F3: servers Codex adds itself", () => {
  it("test_r7_a_server_added_by_codex_stays_and_ours_still_update", async () => {
    const { from, to, written } = await start(ordinary, codexHome);
    await codex(to, ["mcp", "add", "extra", "--", "extra-server", "--flag"]);
    expect((await plan(from, to, written)).changes).toEqual([]);
    await fill(from, { ".claude.json": JSON.stringify({ mcpServers: { files: { command: "npx", args: ["files-mcp@2"] } } }) });
    const p = await plan(from, to, written);
    expect(p.leftOut).toEqual([]);
    const after = parse(text(change(p, ".codex/config.toml")?.after)) as any;
    expect(after.mcp_servers).toEqual({ mine: { command: "my-server" }, extra: { command: "extra-server", args: ["--flag"] }, files: { command: "npx", args: ["files-mcp@2"] } });
    await applyPlan(p, to, written);
    expect((await plan(from, to, written)).changes).toEqual([]);
    await fill(from, { ".claude.json": "{}" });
    const last = parse(text(change(await plan(from, to, written), ".codex/config.toml")?.after)) as any;
    expect(Object.keys(last.mcp_servers).sort()).toEqual(["extra", "mine"]);
  });

  it("test_r7_one_of_our_servers_edited_by_the_user_stays", async () => {
    const { from, to, written } = await start(ordinary, codexHome);
    const now = text(await readFile(join(to, ".codex/config.toml")));
    await fill(to, { ".codex/config.toml": now.replace('"files-mcp"', '"files-mcp", "--mine"') });
    await fill(from, { ".claude.json": JSON.stringify({ mcpServers: { files: { command: "npx", args: ["files-mcp@2"] }, other: { command: "other" } } }) });
    const p = await plan(from, to, written);
    const after = parse(text(change(p, ".codex/config.toml")?.after)) as any;
    expect(after.mcp_servers.files.args).toContain("--mine");
    expect(after.mcp_servers.other).toEqual({ command: "other" });
    expect(items(p)).toContain("server files");
  });
});

describe("F4 and F9: how the user's file is written down", () => {
  it("test_r7_text_that_is_not_utf8_is_left_alone", async () => {
    const to = await home(codexHome);
    await writeFile(join(to, ".codex/AGENTS.md"), Buffer.from("caf\xe9 notes\n", "latin1"));
    const p = await plan(await home(ordinary), to);
    expect(change(p, ".codex/AGENTS.md")).toBeUndefined();
    expect(items(p).some((i) => i.includes("AGENTS.md"))).toBe(true);
  });

  it("test_r7_a_byte_order_mark_stays", async () => {
    const to = await home({ ".codex/config.toml": '\uFEFFmodel = "gpt-6"\n' });
    const p = await plan(await home(ordinary), to);
    expect(Buffer.from(change(p, ".codex/config.toml")?.after ?? []).subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
  });

  it("test_r8_files_with_windows_line_ends_settle", async () => {
    const { from, to, written } = await start(ordinary, { ".codex/AGENTS.md": "# Mine\r\nText.\r\n", ".codex/config.toml": 'model = "gpt-6"\r\n' });
    expect((await plan(from, to, written)).changes).toEqual([]);
    for (const file of [".codex/AGENTS.md", ".codex/config.toml"]) {
      await fill(to, { [file]: text(await readFile(join(to, file))).replace(/\r?\n/g, "\r\n") });
    }
    expect((await plan(from, to, written)).changes).toEqual([]);
    await fill(from, { ".claude/rules/git.md": "Prefer big commits.\n" });
    const after = text(change(await plan(from, to, written), ".codex/AGENTS.md")?.after);
    expect(after.match(/hermitcrab:setup:start/g)).toHaveLength(1);
    expect(after.startsWith("# Mine\r\nText.\r\n")).toBe(true);
  });
});

describe("F5: links between the two AIs' files", () => {
  it("test_r8_codex_files_linked_to_claude_codes_are_left_alone", async () => {
    const dir = await home({ ...ordinary, ".codex/config.toml": "" });
    await symlink(join(dir, ".claude/CLAUDE.md"), join(dir, ".codex/AGENTS.md"));
    await fill(dir, { ".agents/keep": "" });
    await symlink(join(dir, ".claude/skills"), join(dir, ".agents/skills"));
    const p = await plan(dir, dir);
    expect(p.changes.map((c) => c.path).sort()).toEqual([".codex/agents/tester.toml", ".codex/config.toml"]);
    expect(items(p).filter((i) => /AGENTS\.md|\.agents\/skills/.test(i))).toHaveLength(2);
  });
});

describe("F6 and F7: nothing vanishes on the way", () => {
  it("test_r2_subagents_in_folders_and_skills_inside_skills_arrive", async () => {
    const p = await plan(await home({
      ".claude/agents/git/x.md": "---\nname: x\ndescription: d\n---\nNested agent.\n",
      ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: d\n---\nOuter.\n",
      ".claude/skills/s/sub/SKILL.md": "---\nname: sub\ndescription: d\n---\nInner.\n",
    }), await home());
    const all = p.changes.map((c) => text(c.after)).join();
    expect(["Nested agent.", "Outer.", "Inner."].every((t) => all.includes(t))).toBe(true);
  });

  it.each([["plain", '"**/*.py"', "`**/*.py`"], ["with braces", '"src/**/*.{ts,tsx}, docs/*.md"', "`src/**/*.{ts,tsx}`, `docs/*.md`"]])("test_r11_paths_as_text_%s", async (_what, paths, shown) => {
    const p = await plan(await home({ ".claude/rules/r.md": `---\npaths: ${paths}\n---\nUse ruff.\n` }), await home());
    expect(text(p.changes[0]?.after)).toContain(`Applies only to files matching ${shown}.\nUse ruff.`);
  });
});

describe("F8: skills Codex finds elsewhere", () => {
  it.each([
    ["in the older folder", ".codex/skills/review/SKILL.md"],
    ["under another folder name", ".agents/skills/my-review/SKILL.md"],
  ])("test_r7_a_skill_of_the_same_name_%s", async (_where, path) => {
    const p = await plan(await home(ordinary), await home({ [path]: "---\nname: review\ndescription: mine\n---\nMine.\n" }));
    expect(p.changes.some((c) => c.path.startsWith(".agents/skills/review/"))).toBe(false);
    expect(items(p)).toContain("skill review");
  });
});

describe("F11: text arrives once", () => {
  it("test_r5_a_rule_the_main_file_pulls_in_arrives_once", async () => {
    const p = await plan(await home({ ".claude/CLAUDE.md": "Main.\n@rules/git.md\n", ".claude/rules/git.md": "---\ndescription: x\n---\nSmall commits.\n" }), await home());
    const after = text(p.changes[0]?.after);
    expect(after.match(/Small commits\./g)).toHaveLength(1);
    expect(after).not.toContain("description: x");
  });

  it("test_r5_a_link_loop_in_rules_gives_each_rule_once", async () => {
    const setup = await collectClaudeCode(await home({ ".claude/rules/a.md": "A.\n", ".claude/rules/again": { link: "." } }));
    expect([...setup.files.keys()]).toEqual(["rules/a.md"]);
  });

  it("test_r5_an_indented_code_block_is_left_alone", async () => {
    const setup = await collectClaudeCode(await home({ ".claude/CLAUDE.md": "Example:\n\n    @two.md\n", ".claude/two.md": "TWO\n" }));
    expect(text(setup.files.get("rules/CLAUDE.md")?.bytes)).not.toContain("TWO");
  });
});

describe("F12: chats that are not plain text", () => {
  const node = (id: string, parent: string | null, content: unknown, role = "user") => ({ id, parent, message: { id, author: { role }, content } });
  it("test_r13_spoken_words_come_back", () => {
    const got = readChatGPTExport(JSON.stringify([{ conversation_id: "v", current_node: "a", mapping: { a: node("a", null, { content_type: "multimodal_text", parts: [{ content_type: "audio_transcription", text: "I live by the sea.", direction: "in" }, { content_type: "audio_asset_pointer" }] }) } }]));
    expect(got.chats[0]?.messages.map((m) => m.text)).toEqual(["I live by the sea."]);
  });

  it("test_r13_a_chat_with_a_missing_start_keeps_the_rest", () => {
    const got = readChatGPTExport(JSON.stringify([{ conversation_id: "m", current_node: "b", mapping: { b: node("b", "gone", { content_type: "text", parts: ["Still here."] }) } }]));
    expect(got.chats[0]?.messages.map((m) => m.text)).toEqual(["Still here."]);
    expect(got.shortened).toEqual(["chatgpt:m"]);
  });

  it("test_r13_a_long_message_stays_whole", () => {
    const got = readChatGPTExport(JSON.stringify([{ conversation_id: "l", current_node: "a", mapping: { a: node("a", null, { content_type: "text", parts: ["a".repeat(30_000)] }) } }]));
    expect(got.shortened).toEqual([]);
    expect(got.chats[0]?.messages[0]?.text).toHaveLength(30_000);
  });
});

describe("F13: the user's words stay", () => {
  it("test_r6_text_that_only_resembles_a_mark_stays", async () => {
    const p = await plan(await home({ ".claude/CLAUDE.md": "# hermitcrab: my notes\nA.\n<!-- hermitcrab:setup:start -->\nB.\n" }), await home());
    const after = text(p.changes[0]?.after);
    expect(after).toContain("# hermitcrab: my notes\nA.\nB.");
    expect(after.match(/hermitcrab:setup:start/g)).toHaveLength(1);
  });

  it("test_r12_a_price_is_not_an_argument", async () => {
    const p = await plan(await home({ ".claude/commands/tea.md": "Tea costs $5 today.\n" }), await home());
    expect(text(p.changes[0]?.after)).toContain("Tea costs $5 today.");
  });
});

describe("F14: smaller losses are said", () => {
  it("test_r11_other_settings_are_named_without_their_values", async () => {
    const p = await plan(await home({ ".claude/settings.json": JSON.stringify({ env: { A: "planted" }, enabledPlugins: { x: true }, model: "opus" }) }), await home());
    expect(p.leftOut).toHaveLength(1);
    expect(p.leftOut[0]?.reason).toContain("enabledPlugins, env, model");
    expect(JSON.stringify(p.leftOut)).not.toContain("planted");
  });

  it("test_r11_servers_of_single_projects", async () => {
    const p = await plan(await home({ ".claude.json": JSON.stringify({ projects: { "/planted/path": { mcpServers: { a: { command: "a" } } } } }) }), await home());
    expect(items(p)).toEqual(["servers set up for one project"]);
    expect(JSON.stringify(p.leftOut)).not.toContain("planted");
  });

  it.each([["command", ".claude/commands/st.md"], ["skill", ".claude/skills/st/SKILL.md"]])("test_r11_shell_blocks_in_a_%s", async (_kind, path) => {
    const p = await plan(await home({ [path]: "---\nname: st\ndescription: d\n---\nState:\n```!\ngit status\n```\n" }), await home());
    expect(p.leftOut.filter((l) => /\bst\b/.test(l.item) && /shell/.test(l.reason))).toHaveLength(1);
  });

  it("test_r9_a_script_that_becomes_runnable_is_a_change", async () => {
    const { from, to, written } = await start({ ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: d\n---\nB.\n", ".claude/skills/s/go.sh": "echo\n" });
    await chmod(join(from, ".claude/skills/s/go.sh"), 0o755);
    const p = await plan(from, to, written);
    expect(p.changes.map((c) => [c.path, c.executable, c.runs])).toEqual([[".agents/skills/s/go.sh", true, [".agents/skills/s/go.sh"]]]);
  });

  it("test_r10_a_kind_of_connection_codex_lacks", async () => {
    const p = await plan(await home({ ".claude.json": JSON.stringify({ mcpServers: { w: { type: "ws", url: "wss://example.com" } } }) }), await home());
    expect(p.changes).toEqual([]);
    expect(items(p)).toEqual(["server w"]);
  });
});

describe("F15: wider property tests", () => {
  const name = fc.stringMatching(/^[a-z][a-z0-9]{0,6}$/);
  const line = fc.stringMatching(/^[A-Za-z0-9 .,'"#*_`<>:$@!|-]{1,40}$/);

  it("test_r8_property_whole_setups_settle_and_the_users_lines_stay", async () => {
    const mine = fc.array(line, { maxLength: 4 });
    const setup = fc.record({
      main: fc.array(line, { maxLength: 4 }), mine,
      rules: fc.dictionary(name, line, { maxKeys: 2, noNullPrototype: true }), commands: fc.dictionary(name, line, { maxKeys: 2, noNullPrototype: true }),
      agents: fc.dictionary(name, line, { maxKeys: 2, noNullPrototype: true }), servers: fc.dictionary(name, name, { maxKeys: 2, noNullPrototype: true }), windows: fc.boolean(),
    });
    await fc.assert(fc.asyncProperty(setup, async (s) => {
      const claude: Tree = { ".claude/CLAUDE.md": s.main.join("\n"), ".claude/rules/always.md": "Always.\n", ".claude.json": JSON.stringify({ mcpServers: Object.fromEntries(Object.entries(s.servers).map(([k, v]) => [k, { command: v, env: { [k.toUpperCase()]: "value" } }])) }) };
      for (const [k, v] of Object.entries(s.rules)) claude[`.claude/rules/${k}.md`] = `---\npaths: "${k}/*.ts"\n---\n${v}\n`;
      for (const [k, v] of Object.entries(s.commands)) claude[`.claude/commands/${k}.md`] = `${v}\n`;
      for (const [k, v] of Object.entries(s.agents)) claude[`.claude/agents/${k}.md`] = `---\nname: ${k}\ndescription: made up\n---\n${v}\n`;
      const own = [...s.mine, "last"].join(s.windows ? "\r\n" : "\n");
      const { from, to, written } = await start(claude, { ".codex/AGENTS.md": own, ".codex/config.toml": `model = "x" # mine${s.windows ? "\r\n" : "\n"}` });
      expect((await plan(from, to, written)).changes).toEqual([]);
      expect(text(await readFile(join(to, ".codex/AGENTS.md"))).startsWith(own)).toBe(true);
      await fill(from, { ".claude/CLAUDE.md": "", ".claude/rules/always.md": "", ".claude.json": "{}", ...Object.fromEntries(Object.keys(s.rules).map((k) => [`.claude/rules/${k}.md`, ""])) });
      const p = await plan(from, to, written);
      expect(text(change(p, ".codex/AGENTS.md")?.after).trimEnd()).toBe(own.trimEnd());
    }), { numRuns: 8, seed: 5 });
  });

  it("test_r4_property_keys_under_many_names", async () => {
    const value = fc.stringMatching(/^[A-Za-z0-9]{8,30}$/).map((v) => `PLANT${v}`);
    const flag = fc.constantFrom("--password", "--api-token", "--pat", "--clientSecret", "--auth", "-H", "--header");
    await fc.assert(fc.asyncProperty(fc.array(fc.tuple(flag, value, fc.boolean()), { minLength: 1, maxLength: 5 }), async (plants) => {
      const servers = Object.fromEntries(plants.map(([f, v, joined], i) => {
        const words = /^-H$|header/.test(f) ? [f, `X-Key: ${v}`] : joined ? [`${f}=${v}`] : [f, v];
        return [`s${i}`, { command: "c", args: words }];
      }));
      const setup = await collectClaudeCode(await home({ ".claude.json": JSON.stringify({ mcpServers: servers }) }));
      expect(setup.leftOut).toHaveLength(plants.length);
      expect(JSON.stringify([setup.leftOut, setup.keys, [...setup.files].map(([k, f]) => k + text(f.bytes))])).not.toContain("PLANT");
    }), { numRuns: 40, seed: 9 });
  });
});
