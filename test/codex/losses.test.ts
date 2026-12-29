import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import { home, ordinary, text, type Tree } from "../helpers/homes.ts";

const plan = async (tree: Tree) => planCodex(await collectClaudeCode(await home(tree)), await home());
const said = (p: { leftOut: { item: string; reason: string }[] }, item: RegExp, reason: RegExp) => p.leftOut.filter((l) => item.test(l.item) && reason.test(l.reason)).length;

describe("claude-code-to-codex, R11: what doesn't carry over is said", () => {
  it("test_r11_path_limited_rule", async () => {
    const p = await plan({ ".claude/rules/python.md": '---\npaths: ["**/*.py"]\n---\nUse ruff.\n' });
    expect(said(p, /python/, /\*\*\/\*\.py/)).toBe(1);
    expect(text(p.changes[0]?.after)).toContain("Applies only to files matching `**/*.py`.\nUse ruff.");
  });

  it("test_r11_subagent_tools_and_model", async () => {
    const p = await plan({ ".claude/agents/t.md": "---\nname: t\ndescription: d\ntools: Read, Bash\nmodel: sonnet\n---\nBody.\n" });
    expect(said(p, /\bt\b/, /tools/)).toBe(1);
    expect(said(p, /\bt\b/, /model/)).toBe(1);
  });

  it("test_r11_skill_allowed_tools", async () => {
    const p = await plan({ ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: d\nallowed-tools: Read\n---\nBody.\n" });
    expect(said(p, /\bs\b/, /tools/)).toBe(1);
  });

  it("test_r11_hooks_and_permissions", async () => {
    const p = await plan({ ...ordinary, ".claude/settings.json": JSON.stringify({ permissions: { allow: ["Bash(git status:*)"] }, hooks: { Stop: [{ hooks: [{ type: "command", command: "echo hi" }] }] } }) });
    expect(said(p, /hook/i, /./)).toBe(1);
    expect(said(p, /permission/i, /./)).toBe(1);
    expect(p.changes.some((c) => /hooks\.json|\.rules$/.test(c.path))).toBe(false);
    expect(p.changes.map((c) => text(c.after)).join()).not.toMatch(/approval_policy|auto_review/);
  });

  it("test_r11_nothing_is_reported_for_a_plain_setup", async () => {
    const p = await plan(ordinary);
    expect(p.leftOut).toEqual([]);
    expect(p.changes.length).toBe(6);
  });
});

describe("claude-code-to-codex, R12: commands become skills", () => {
  it("test_r12_same_name_with_arguments_in_words", async () => {
    const p = await plan({ ".claude/commands/fix.md": "---\ndescription: Fix an issue\n---\nFix issue $ARGUMENTS and explain why.\n" });
    const skill = text(p.changes.find((c) => c.path === ".agents/skills/fix/SKILL.md")?.after);
    expect(skill).toContain("name: fix");
    expect(skill).toContain("description: Fix an issue");
    expect(skill).toContain("Fix issue (the text the user gave with this request) and explain why.");
    expect(p.changes.some((c) => c.path.startsWith(".codex/prompts"))).toBe(false);
  });

  it("test_r12_numbered_arguments_in_words", async () => {
    const p = await plan({ ".claude/commands/pr/open.md": "Open $1 as $ARGUMENTS[1], it costs $100.\n" });
    const skill = p.changes.find((c) => c.path === ".agents/skills/pr-open/SKILL.md");
    expect(text(skill?.after)).toContain("Open (part 1 of the text the user gave with this request) as (part 2 of the text the user gave with this request), it costs $100.");
  });

  it("test_r12_a_command_without_a_description_gets_one", async () => {
    const p = await plan({ ".claude/commands/tidy.md": "Tidy the imports.\nThen stop.\n" });
    expect(text(p.changes[0]?.after)).toMatch(/description: .*Tidy the imports/);
  });

  it("test_r11_shell_line_in_a_command", async () => {
    const p = await plan({ ".claude/commands/st.md": "---\ndescription: Status\n---\nState: !`git status`\n" });
    expect(said(p, /\bst\b/, /shell/)).toBe(1);
  });

  it("test_r12_a_command_named_like_a_skill_is_reported", async () => {
    const p = await plan({ ".claude/commands/review.md": "Do it.\n", ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: d\n---\nSkill body.\n" });
    expect(text(p.changes.find((c) => c.path === ".agents/skills/review/SKILL.md")?.after)).toContain("Skill body.");
    expect(said(p, /review/, /same name/)).toBe(1);
  });
});
