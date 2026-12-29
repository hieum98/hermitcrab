import * as fc from "fast-check";
import { mkdir, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { BLOCK_LIMIT, writeAbout } from "../../src/connectors/codex/about.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import type { Fact, Plan, Setup } from "../../src/core/types.ts";
import { applyPlan, codexHome, fill, home, ordinary, text } from "../helpers/homes.ts";
import { whatCodexSees } from "../helpers/real-codex.ts";

let n = 0;
const fact = (t: string, more: Partial<Fact> = {}): Fact => ({ id: `f${n++}`, text: t, kind: "preference", scope: "all", home: "personal", status: "active", sources: [{ ai: "claude-code", ref: "a#0", date: "2026-12-22" }], approved: "2026-12-22", updated: "2026-12-22", replaces: [], ...more });
const nothing: Setup = { files: new Map(), keys: [], leftOut: [] };
const change = (p: Plan, path: string) => p.changes.find((c) => c.path === path);
const bytes = (t: string) => new TextEncoder().encode(t).length;
const part = (agents: string) => /<!-- hermitcrab:about:start -->[\s\S]*?<!-- hermitcrab:about:end [0-9a-f]+ -->/.exec(agents)?.[0] ?? "";
const everything = (p: Plan) => p.changes.map((c) => text(c.after)).join("\n");

describe("claude-code-to-codex, R24: facts for Codex", () => {
  it("test_r24_the_block_and_the_skill", async () => {
    const facts = [
      fact("Prefers tabs", { updated: "2026-12-01" }), fact("Prefers short answers", { updated: "2026-12-20" }), fact("Always run the tests first", { kind: "instruction", updated: "2026-01-01" }),
      fact("Works on compilers", { kind: "fact" }), fact("Mia is the designer", { kind: "person" }), fact("Uses pnpm", { kind: "project", scope: "project:app" }), fact("The launch is in May", { kind: "project", scope: "project:shop" }),
      fact("RETIREDTEXT", { status: "retired" }), fact("REJECTEDTEXT", { status: "rejected" }),
    ];
    const p = await planCodex(nothing, await home(), {}, facts);
    const block = part(text(change(p, ".codex/AGENTS.md")?.after));
    const order = ["Always run the tests first", "Prefers short answers", "Prefers tabs"].map((t) => block.indexOf(`- ${t}\n`));
    expect(order.every((at) => at > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const t of ["Works on compilers", "Mia", "pnpm", "May"]) expect(block).not.toContain(t);
    expect(block).toMatch(/about-me/);
    expect(block).toMatch(/\bopen\b.*\bwhen\b/i);
    const skill = (name: string) => text(change(p, `.agents/skills/about-me/${name}`)?.after);
    expect(skill("SKILL.md")).toMatch(/^---\nname: about-me\ndescription: /);
    expect(skill("people.md")).toContain("- Mia is the designer");
    expect(skill("facts.md")).toContain("- Works on compilers");
    expect(skill("projects.md")).toMatch(/## app\n\n- Uses pnpm\n\n## shop\n\n- The launch is in May/);
    for (const file of ["people.md", "facts.md", "projects.md"]) expect(skill("SKILL.md")).toContain(file);
    expect(everything(p)).not.toMatch(/RETIREDTEXT|REJECTEDTEXT/);
  });

  it("test_r24_five_hundred_facts_fit_and_none_is_cut_or_lost", async () => {
    const facts = Array.from({ length: 500 }, (_, i) => fact(`Fact number ${i} says ${"words ".repeat(i % 17)}end${i}.`, { kind: (["preference", "instruction", "fact"] as const)[i % 3] ?? "fact" }));
    const p = await planCodex(nothing, await home(), {}, facts);
    const block = part(text(change(p, ".codex/AGENTS.md")?.after));
    expect(bytes(block)).toBeLessThanOrEqual(BLOCK_LIMIT);
    expect(bytes(block)).toBeGreaterThan(BLOCK_LIMIT * 0.8);
    const all = everything(p);
    for (const f of facts) expect(all.split(`- ${f.text}\n`)).toHaveLength(2);
  });

  it("test_r24_property_limit_and_completeness_for_any_text", async () => {
    const words = fc.string({ unit: fc.constantFrom("a", " ", "\n", "é", "漢", "😀", "-", "#", "`", "<!-- hermitcrab:about:start -->"), minLength: 1, maxLength: 900 }).filter((t) => t.trim().length > 0);
    await fc.assert(fc.property(fc.array(fc.tuple(words, fc.constantFrom("instruction", "preference", "fact", "note") as fc.Arbitrary<Fact["kind"]>), { maxLength: 30 }), (list) => {
      const { block, files } = writeAbout(list.map(([t, kind]) => fact(t, { kind })), "about-me");
      expect(bytes(block)).toBeLessThanOrEqual(BLOCK_LIMIT - 100); // the marks need room too
      const lines = `${block}\n${[...files.values()].map((f) => text(f.bytes)).join("\n")}`.split("\n").filter((l) => l.startsWith("- ")).length;
      expect(lines).toBeGreaterThanOrEqual(list.length);
    }), { seed: 12, numRuns: 100 });
  });

  it("test_r24_text_over_several_lines_stays_one_bullet", () => {
    const { block } = writeAbout([fact("Use real databases.\n\n**Why:** mocks lie.")], "about-me");
    expect(block).toContain("- Use real databases.\n\n  **Why:** mocks lie.\n");
  });

  it("test_r24_no_facts_leave_nothing_behind", async () => {
    const to = await home(codexHome);
    const facts = [fact("Prefers tabs"), fact("Mia is the designer", { kind: "person" })];
    const first = await planCodex(nothing, to, {}, facts);
    const written = await applyPlan(first, to);
    expect((await planCodex(nothing, to, written, facts)).changes).toEqual([]);
    const second = await planCodex(nothing, to, written, []);
    expect(second.changes.map((c) => [c.action, c.path])).toEqual([["delete", ".agents/skills/about-me/SKILL.md"], ["delete", ".agents/skills/about-me/people.md"], ["update", ".codex/AGENTS.md"]]);
    expect(text(change(second, ".codex/AGENTS.md")?.after)).toBe(codexHome[".codex/AGENTS.md"]);
  });

  it("test_r24_an_edit_in_one_part_does_not_stop_the_other", async () => {
    const from = await home(ordinary);
    const to = await home(codexHome);
    const setup = await collectClaudeCode(from);
    const written = await applyPlan(await planCodex(setup, to, {}, [fact("Prefers tabs")]), to);
    const agents = text(await readFile(join(to, ".codex/AGENTS.md")));
    await fill(to, { ".codex/AGENTS.md": agents.replace("Prefer small commits.", "Prefer tiny commits.") });
    const p = await planCodex(setup, to, written, [fact("Prefers spaces")]);
    const after = text(change(p, ".codex/AGENTS.md")?.after);
    expect(after).toContain("- Prefers spaces\n");
    expect(after).not.toContain("- Prefers tabs\n");
    expect(after).toContain("Prefer tiny commits.");
    expect(p.leftOut.some((l) => l.item.includes("AGENTS.md") && /edited/.test(l.reason))).toBe(true);
  });

  it("test_r24_without_facts_given_the_block_is_left_alone", async () => {
    const to = await home();
    const written = await applyPlan(await planCodex(nothing, to, {}, [fact("Prefers tabs"), fact("Mia", { kind: "person" })]), to);
    expect(Object.keys(written).length).toBeGreaterThan(1);
    expect((await planCodex(nothing, to, written)).changes).toEqual([]);
  });

  it("test_r24_the_users_own_about_me_skill", async () => {
    const own = "---\nname: about-me\ndescription: mine\n---\nMine.\n";
    const facts = [fact("Prefers tabs"), fact("Mia is the designer", { kind: "person" })];
    const inClaude = await planCodex(await collectClaudeCode(await home({ ".claude/skills/about-me/SKILL.md": own })), await home(), {}, facts);
    expect(text(change(inClaude, ".agents/skills/about-me/SKILL.md")?.after)).toContain("Mine.");
    expect(text(change(inClaude, ".agents/skills/about-the-user/people.md")?.after)).toContain("Mia");
    expect(part(text(change(inClaude, ".codex/AGENTS.md")?.after))).toContain("about-the-user");
    const inCodex = await planCodex(nothing, await home({ ".agents/skills/about-me/SKILL.md": own }), {}, facts);
    expect(inCodex.changes.some((c) => c.path.startsWith(".agents/skills/about-me/"))).toBe(false);
    expect(everything(inCodex)).toContain("Mia is the designer");
  });

  it("test_r24_the_real_codex_shows_the_block_and_the_skills_name", async () => {
    const to = await home(codexHome);
    await applyPlan(await planCodex(await collectClaudeCode(await home(ordinary)), to, {}, [fact("Prefers tabs over spaces"), fact("Mia is the designer", { kind: "person" })]), to);
    const seen = await whatCodexSees(to);
    expect(seen.split("- Prefers tabs over spaces")).toHaveLength(2);
    expect(seen).toContain("- about-me: ");
    expect(seen).not.toContain("Mia is the designer");
  });
});

describe("claude-code-to-codex, R25: the length Codex reads", () => {
  it("test_r25_a_file_over_the_limit_is_reported_before_writing", async () => {
    const long = `${"A line of instructions.\n".repeat(1500)}THE-LAST-LINE\n`;
    const to = await home();
    const p = await planCodex(await collectClaudeCode(await home({ ".claude/CLAUDE.md": long })), to);
    expect(p.leftOut.some((l) => l.item === "~/.codex/AGENTS.md" && /32 KB/.test(l.reason))).toBe(true);
    expect(text(change(p, ".codex/AGENTS.md")?.after)).toContain("THE-LAST-LINE"); // never shortened
    await applyPlan(p, to);
    expect(await whatCodexSees(to)).toContain("THE-LAST-LINE"); // the real Codex only warns: its limit is for project files
  });

  it("test_r25_a_short_file_is_not", async () => {
    const p = await planCodex(await collectClaudeCode(await home(ordinary)), await home());
    expect(p.leftOut).toEqual([]);
    expect(p.changes.length).toBeGreaterThan(0);
  });
});

describe("claude-code-to-codex, R26: nothing Hermitcrab wrote comes back as setup", () => {
  const secretFact = fact("PERSONALTEXT is personal", { kind: "instruction" });
  const other = fact("PERSONALTEXT too", { kind: "person" });
  const allText = (setup: Setup) => [...setup.files].map(([k, f]) => k + text(f.bytes)).join("\n");

  it("test_r26_through_a_linked_or_pulled_in_agents_file", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Own text.\n@~/.codex/AGENTS.md\n", ".codex/AGENTS.md": "Codex text.\n" });
    const written = await applyPlan(await planCodex(await collectClaudeCode(dir), dir, {}, [secretFact, other]), dir);
    const again = await collectClaudeCode(dir, written);
    expect(allText(again)).toContain("Own text.");
    expect(allText(again)).toContain("Codex text.");
    expect(allText(again)).not.toMatch(/PERSONALTEXT|hermitcrab:/);
    expect((await planCodex(again, dir, written, [secretFact, other])).changes).toEqual([]);
  });

  it("test_r26_through_a_shared_skills_folder", async () => {
    const dir = await home({ ".agents/skills/mine/SKILL.md": "---\nname: mine\ndescription: d\n---\nMine.\n", ".claude/commands/fix.md": "Fix it.\n" });
    await mkdir(join(dir, ".claude"), { recursive: true });
    await symlink(join(dir, ".agents/skills"), join(dir, ".claude/skills"));
    const written = await applyPlan(await planCodex(await collectClaudeCode(dir), dir, {}, [secretFact, other]), dir);
    expect(Object.keys(written).some((p) => p.includes("about-me"))).toBe(true);
    const again = await collectClaudeCode(dir, written);
    expect([...again.files.keys()]).toEqual(["commands/fix.md", "skills/mine/SKILL.md"]);
    expect(allText(await collectClaudeCode(dir))).not.toContain("PERSONALTEXT"); // even when the list of written files is lost
  });
});
