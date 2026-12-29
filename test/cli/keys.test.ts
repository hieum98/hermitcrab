import * as fc from "fast-check";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { crab, facts, machine, memoryFolder, PORT, PULL, saved, YES } from "../helpers/cli.ts";
import { fill, home, KEY, ordinary, text } from "../helpers/homes.ts";

const alnum = (n: number) => fc.string({ unit: fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"), minLength: n, maxLength: n }).map((t) => `a1B${t.slice(3)}`);
const token = fc.oneof(
  alnum(36).map((t) => ["ghp", t].join("_")), alnum(40).map((t) => ["sk", "ant", t].join("-")), alnum(34).map((t) => ["hf", t].join("_")),
  alnum(16).map((t) => `AKIA${t.toUpperCase()}`), fc.tuple(alnum(20), alnum(30), alnum(20)).map(([a, b, c]) => `eyJ${a}.eyJ${b}.${c}`),
);
const secret = alnum(14); // no known shape: only its name gives it away

/** Every file of Hermitcrab's own, and everything it wrote for Codex. */
async function traces(dir: string): Promise<string> {
  const out: string[] = [];
  for (const top of [machine(dir), join(dir, ".codex"), join(dir, ".agents")]) {
    for (const entry of await readdir(top, { recursive: true, withFileTypes: true }).catch(() => [])) {
      const path = join(entry.parentPath, entry.name);
      if (entry.isFile() && !/\/runs\/[^/]+\/files\//.test(path)) out.push(path, await readFile(path, "latin1"));
    }
  }
  return out.join("\n");
}

describe("claude-code-to-codex, R32: keys", () => {
  it("test_r32_property_twenty_planted_keys_turn_up_nowhere", async () => {
    await fc.assert(fc.asyncProperty(fc.array(token, { minLength: 16, maxLength: 16 }), fc.array(secret, { minLength: 4, maxLength: 4 }), async (k, s) => {
      const dir = await home(ordinary);
      const mem = memoryFolder(dir);
      await fill(dir, {
        ".claude/CLAUDE.md": `Be brief.\nUse ${k[0]} for the API.\n`,
        ".claude/rules/one.md": `---\npaths: ["*.py"]\n---\napi_key = "${s[0]}"\n`,
        ".claude/rules/two.md": "Read this:\n@~/more.md\n",
        "more.md": `Token ${k[1]}\n`,
        ".claude/skills/review/SKILL.md": `---\nname: review\ndescription: Uses ${k[2]}\n---\nReview.\n`,
        ".claude/skills/deploy/SKILL.md": "---\nname: deploy\ndescription: Deploys\n---\nDeploy.\n",
        ".claude/skills/deploy/go.sh": { run: `curl -H "Authorization: Bearer ${k[3]}" x\n` },
        ".claude/commands/fix.md": `Login with password=${s[1]} first.\n`,
        ".claude/agents/tester.md": `---\nname: tester\ndescription: Tests\n---\nKey: ${k[4]}\n`,
        ".claude/settings.json": JSON.stringify({ env: { A: k[5] }, hooks: { Stop: [{ hooks: [{ type: "command", command: `x ${k[6]}` }] }] }, permissions: { allow: [`Bash(x ${k[7]})`] } }),
        ".claude.json": JSON.stringify({
          oauthAccount: { token: k[8] },
          projects: { "/p": { mcpServers: { p: { command: "p", env: { P: k[9] } } } } },
          mcpServers: {
            a: { command: "a", env: { A_TOKEN: k[10] } }, b: { type: "http", url: "https://b.example/mcp", headers: { "X-Key": k[11] } },
            c: { command: "c", args: ["--api-key", s[2]] }, d: { type: "http", url: `https://d.example/mcp?key=${k[12]}` },
          },
        }),
        [`${mem}/me.md`]: `---\nname: me\ntype: user\n---\n- Prefers tabs\n- The deploy key is ${k[13]}\n\n## Token ${k[14]}\n\n- Has a dog\n`,
        [`${mem}/MEMORY.md`]: `The staging password is ${s[3]}\n`,
        ".codex/AGENTS.md": "Mine.\n",
        ".codex/config.toml": `[mcp_servers.own]\ncommand = "own"\nenv = { K = "own-${k[15]}" }\n`,
      });
      const said = [];
      for (const command of [`${PORT} --dry-run`, PORT, "status", PORT, "undo"]) said.push(await crab(command, dir, YES));
      await crab(PULL, dir, YES);
      const all = `${await traces(dir)}\n${said.map((r) => r.said).join("\n")}`;
      const own = `own-${k[15]}`;
      for (const [n, value] of [...k, ...s].entries()) expect([n, all.replaceAll(own, "").includes(value)]).toEqual([n, false]);
      expect(all.split(own)).toHaveLength(2); // the user's own line in Codex stays, in that file only
      expect(await facts(dir)).toEqual(["Prefers tabs"]);
      const kept = await saved(dir);
      expect([...kept.setup.keys()]).toEqual(["mcp.jsonc", "rules/git.md"]);
      expect(text(kept.setup.get("mcp.jsonc")?.bytes)).toContain("${A_TOKEN}");
    }), { seed: 32, numRuns: 4 });
  }, 120_000);

  it("test_r32_what_is_held_back_is_named_with_its_place", async () => {
    const dir = await home({ ".claude/rules/a.md": `One.\nTwo ${KEY}\n`, ".claude/rules/b.md": "Rule b.\n", ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: S\n---\nS.\n", ".claude/skills/s/go.sh": `x\n${KEY}\n` });
    const got = await crab("push", dir);
    expect(got.code).toBe(0);
    expect(got.said).toMatch(/rule a.*key/);
    expect(got.said).toMatch(/skill s.*go\.sh.*line 2.*key/);
    expect([...(await saved(dir)).setup.keys()]).toEqual(["rules/b.md"]);
  });

  it("test_r32_a_file_held_back_later_is_not_taken_for_removed", async () => {
    const dir = await home({ ".claude/rules/a.md": "Rule a.\n", ".claude/rules/b.md": "Rule b.\n" });
    await crab(PORT, dir);
    await fill(dir, { ".claude/rules/a.md": `Rule a ${KEY}\n` });
    const got = await crab(PORT, dir, []);
    expect(got.asked).toEqual([]);
    expect(await readFile(join(dir, ".codex/AGENTS.md"), "utf8")).toContain("Rule a.");
  });

  it("test_r32_ordinary_words_about_keys_are_not_held_back", async () => {
    const dir = await home({ ".claude/rules/a.md": "Never print a token. The password: ask the user for it.\nRead the API key from `$OPENAI_API_KEY`.\n`token: string` stands in the type.\n" });
    await crab("push", dir);
    expect((await saved(dir)).setup.size).toBe(1);
  });

  it("test_r32_a_broken_file_is_named_without_its_text", async () => {
    const dir = await home({ ...ordinary, ".claude.json": `{"mcpServers": {"a": "${KEY}` });
    const got = await crab("push", dir);
    expect(got.said).toContain("~/.claude.json");
    expect(got.said).not.toContain(KEY);
  });
});
