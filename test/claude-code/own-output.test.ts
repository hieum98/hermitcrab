// What Hermitcrab wrote never comes back as the user's own setup.
import { cp, mkdir, readFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import type { Fact, Plan, Setup } from "../../src/core/types.ts";
import { applyPlan, fill, home, text } from "../helpers/homes.ts";

const today = "2026-12-22";
const src = { ai: "claude-code", ref: "a#0", date: today };
const fact = (id: string, t: string, more: Partial<Fact> = {}): Fact => ({ id, text: t, kind: "preference", scope: "all", home: "personal", status: "active", sources: [src], approved: today, updated: today, replaces: [], ...more });
const instruction = fact("1", "PERSONALTEXT one", { kind: "instruction" });
const person = fact("2", "PERSONALTEXT two", { kind: "person" });
const everything = (p: Plan) => p.changes.map((c) => text(c.after)).join("\n");
const allText = (setup: Setup) => [...setup.files].map(([k, f]) => k + text(f.bytes)).join("\n");
const skill = (name: string) => `---\nname: ${name}\ndescription: d\n---\nBody of ${name}.\n`;

describe("claude-code-to-codex, H1: Claude's folders linked to what Hermitcrab wrote", () => {
  it("test_r9_the_only_copy_is_never_removed", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "My rules.\n", ".claude/rules/git.md": "Small commits.\n", ".claude/skills/a/SKILL.md": skill("a"), ".claude/commands/fix.md": "Fix it.\n" });
    const written = await applyPlan(await planCodex(await collectClaudeCode(dir), dir, {}, [instruction, person]), dir);
    await rm(join(dir, ".claude"), { recursive: true });
    await mkdir(join(dir, ".claude"));
    await symlink(join(dir, ".agents/skills"), join(dir, ".claude/skills"));
    await symlink(join(dir, ".codex/AGENTS.md"), join(dir, ".claude/CLAUDE.md"));
    const setup = await collectClaudeCode(dir, written);
    expect(allText(setup)).not.toContain("PERSONALTEXT");
    const p = await planCodex(setup, dir, written, [instruction, person]);
    expect(p.changes).toEqual([]);
    expect(p.leftOut.some((l) => /CLAUDE\.md|AGENTS\.md/.test(l.item))).toBe(true);
  });

  it("test_r26_pulling_in_agents_md_still_lets_edits_through", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Own text.\n@~/.codex/AGENTS.md\n", ".codex/AGENTS.md": "Codex text.\n" });
    const written = await applyPlan(await planCodex(await collectClaudeCode(dir), dir), dir);
    await fill(dir, { ".claude/CLAUDE.md": "Own text.\nMore text.\n@~/.codex/AGENTS.md\n" });
    expect(everything(await planCodex(await collectClaudeCode(dir, written), dir, written))).toContain("More text.");
  });
});

describe("claude-code-to-codex, H2: more routes back into the setup", () => {
  const pulled = async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Own.\n" });
    const written = await applyPlan(await planCodex(await collectClaudeCode(dir), dir, {}, [instruction, person]), dir);
    expect(await readFile(join(dir, ".agents/skills/about-me/people.md"), "utf8")).toContain("PERSONALTEXT");
    return { dir, written };
  };
  it.each([["with the list of written files", true], ["without it", false]])("test_r26_an_about_file_pulled_in_or_linked_%s", async (_how, keep) => {
    const { dir, written } = await pulled();
    await fill(dir, { ".claude/CLAUDE.md": "Own.\n@~/.agents/skills/about-me/people.md\n" });
    await mkdir(join(dir, ".claude/rules"));
    await symlink(join(dir, ".agents/skills/about-me/people.md"), join(dir, ".claude/rules/people.md"));
    const setup = await collectClaudeCode(dir, keep ? written : {});
    expect(allText(setup)).toContain("Own.");
    expect(allText(setup)).not.toContain("PERSONALTEXT");
  });

  it("test_r26_a_block_without_its_end_mark", async () => {
    const { dir, written } = await pulled();
    const file = join(dir, ".codex/AGENTS.md");
    await fill(dir, { ".codex/AGENTS.md": (await readFile(file, "utf8")).replace(/^<!-- hermitcrab:about:end.*$\n/m, ""), ".claude/CLAUDE.md": "Own.\n@~/.codex/AGENTS.md\n" });
    const setup = await collectClaudeCode(dir, written);
    expect(allText(setup)).not.toContain("PERSONALTEXT");
    const p = await planCodex(setup, dir, written, [instruction, person]);
    expect(p.changes.filter((c) => c.path === ".codex/AGENTS.md")).toEqual([]);
    expect(p.leftOut.some((l) => l.item.includes("AGENTS.md"))).toBe(true);
  });

  it("test_r26_a_command_or_skill_linked_to_an_edited_agents_file", async () => {
    const { dir, written } = await pulled();
    await fill(dir, { ".codex/AGENTS.md": `${await readFile(join(dir, ".codex/AGENTS.md"), "utf8")}Edited.\n`, ".claude/skills/s/SKILL.md": skill("s") });
    await mkdir(join(dir, ".claude/commands"));
    await symlink(join(dir, ".codex/AGENTS.md"), join(dir, ".claude/commands/c.md"));
    await cp(join(dir, ".codex/AGENTS.md"), join(dir, ".claude/skills/s/notes.md"));
    const setup = await collectClaudeCode(dir, written);
    expect(allText(setup)).toContain("Edited.");
    expect(allText(setup)).not.toContain("PERSONALTEXT");
  });
});
