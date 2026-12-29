import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { home, ordinary, text } from "../helpers/homes.ts";

describe("claude-code-to-codex, R2: collecting a Claude Code home", () => {
  it("test_r2_ordinary_home_gives_one_setup_tree", async () => {
    const setup = await collectClaudeCode(await home(ordinary));
    expect([...setup.files.keys()].sort()).toEqual([
      "commands/fix.md", "mcp.jsonc", "rules/CLAUDE.md", "rules/git.md",
      "skills/review/SKILL.md", "skills/review/scripts/run.sh", "subagents/tester.md",
    ]);
    expect(setup.files.get("skills/review/scripts/run.sh")?.executable).toBe(true);
    expect(text(setup.files.get("skills/review/scripts/run.sh")?.bytes)).toBe("#!/bin/sh\necho reviewed\n");
    expect(setup.leftOut).toEqual([]);
  });

  it("test_r2_the_users_words_are_not_changed", async () => {
    const setup = await collectClaudeCode(await home(ordinary));
    expect(text(setup.files.get("rules/CLAUDE.md")?.bytes)).toContain("Give the reason first. Ask claude to keep it short.");
  });

  it("test_r2_empty_home_gives_an_empty_tree", async () => {
    const setup = await collectClaudeCode(await home());
    expect(setup).toEqual({ files: new Map(), keys: [], leftOut: [] });
    const other = await collectClaudeCode(await home(ordinary)); // guards against a collector that always returns nothing
    expect(other.files.size).toBe(7);
  });

  it("test_r2_linked_skill_folder_is_copied", async () => {
    const elsewhere = await home({ "deploy/SKILL.md": "---\nname: deploy\ndescription: Ship it\n---\nShip.\n" });
    const setup = await collectClaudeCode(await home({ ".claude/skills/deploy": { link: `${elsewhere}/deploy` } }));
    expect(text(setup.files.get("skills/deploy/SKILL.md")?.bytes)).toContain("Ship.");
  });
});

describe("claude-code-to-codex, R2: what is left behind is said", () => {
  it("test_r2_a_link_out_of_a_skill_is_not_followed", async () => {
    const other = await home({ "secret.txt": "OUTSIDE" });
    const setup = await collectClaudeCode(await home({
      ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: d\n---\nBody.\n",
      ".claude/skills/s/out.txt": { link: `${other}/secret.txt` },
      ".claude/skills/s/gone.txt": { link: "nowhere.txt" },
      ".claude/skills/s/loop": { link: "." },
    }));
    expect([...setup.files.keys()]).toEqual(["skills/s/SKILL.md"]);
    expect(setup.leftOut.map((l) => l.item).sort()).toEqual(["skill s: gone.txt", "skill s: loop", "skill s: out.txt"]);
  });

  it("test_r2_a_skill_without_its_main_file_is_reported", async () => {
    const setup = await collectClaudeCode(await home({ ".claude/skills/empty/notes.txt": "x" }));
    expect(setup.files.size).toBe(0);
    expect(setup.leftOut.some((l) => l.item.includes("empty"))).toBe(true);
  });

  it("test_r2_one_odd_file_does_not_take_the_others_with_it", async () => {
    const setup = await collectClaudeCode(await home({
      ".claude/rules/odd.md": "---\nnot settings\nline: [\n---\nOdd text.\n",
      ".claude/rules/ok.md": "Fine.\n",
      ".claude/commands/odd.md": "---\n: [\n---\nOdd command.\n",
      ".claude/commands/ok.md": "Fine command.\n",
      ".claude/agents/odd.md": "No settings here.\n",
      ".claude/agents/ok.md": "---\nname: ok\ndescription: d\n---\nFine agent.\n",
      ".claude/skills/colon/SKILL.md": "---\nname: colon\ndescription: Use when: asked\n---\nColon body.\n",
      ".claude/skills/plain/SKILL.md": "Say hello first.\n\nThen stop.\n",
    }));
    const file = (path: string) => text(setup.files.get(path)?.bytes);
    expect(file("rules/odd.md")).toContain("not settings\nline: [\n---\nOdd text.");
    expect(file("rules/ok.md")).toContain("Fine.");
    expect(file("commands/odd.md")).toContain("Odd command.");
    expect(file("commands/ok.md")).toContain("Fine command.");
    expect(file("subagents/ok.md")).toContain("Fine agent.");
    expect(file("skills/colon/SKILL.md")).toMatch(/description: .*Use when: asked/);
    expect(file("skills/plain/SKILL.md")).toMatch(/description: .*Say hello first\./);
    expect(setup.leftOut.map((l) => l.item)).toEqual(["subagent odd"]);
  });

  it("test_r2_a_rule_named_claude_does_not_replace_the_main_file", async () => {
    const setup = await collectClaudeCode(await home({ ".claude/CLAUDE.md": "Main.\n", ".claude/rules/CLAUDE.md": "Other.\n" }));
    const all = [...setup.files.values()].map((f) => text(f.bytes)).join();
    expect(["Main.", "Other."].every((t) => all.includes(t))).toBe(true);
  });

  it("test_r2_folders_inside_rules_and_commands_keep_their_names", async () => {
    const setup = await collectClaudeCode(await home({ ".claude/rules/a/x.md": "One.\n", ".claude/rules/b/x.md": "Two.\n", ".claude/commands/git/save.md": "Save.\n" }));
    const all = [...setup.files.values()].map((f) => text(f.bytes)).join();
    expect(["One.", "Two.", "Save."].every((t) => all.includes(t))).toBe(true);
  });
});

describe("claude-code-to-codex, R3: the account file", () => {
  it("test_r3_only_mcp_servers_are_read", async () => {
    const dir = await home({
      ...ordinary,
      ".claude.json": JSON.stringify({
        oauthAccount: { emailAddress: "planted@example.com" },
        projects: { "/x": { history: ["planted history text"] } },
        mcpServers: { files: { command: "npx", args: ["files-mcp"] } },
      }),
    });
    const setup = await collectClaudeCode(dir);
    const all = [...setup.files.values()].map((f) => text(f.bytes)).join("\n") + JSON.stringify([setup.keys, setup.leftOut]);
    expect(all).toContain("files-mcp");
    expect(all).not.toContain("planted");
  });
});
