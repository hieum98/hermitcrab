// Every fact has a place, or the report says so.
import * as fc from "fast-check";
import { symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BLOCK_LIMIT, writeAbout } from "../../src/connectors/codex/about.ts";
import { planCodex } from "../../src/connectors/codex/plan.ts";
import type { Fact, Plan, Setup } from "../../src/core/types.ts";
import { home, text } from "../helpers/homes.ts";

const today = "2026-12-22";
const src = { ai: "claude-code", ref: "a#0", date: today };
const fact = (id: string, t: string, more: Partial<Fact> = {}): Fact => ({ id, text: t, kind: "preference", scope: "all", home: "personal", status: "active", sources: [src], approved: today, updated: today, replaces: [], ...more });
const instruction = fact("1", "PERSONALTEXT one", { kind: "instruction" });
const person = fact("2", "PERSONALTEXT two", { kind: "person" });
const nothing: Setup = { files: new Map(), keys: [], leftOut: [] };
const everything = (p: Plan) => p.changes.map((c) => text(c.after)).join("\n");
const skill = (name: string) => `---\nname: ${name}\ndescription: d\n---\nBody of ${name}.\n`;

describe("claude-code-to-codex, H3: every fact has a place, or it's said", () => {
  const list = [instruction, person];
  it("test_r24_agents_md_linked_to_claude_md", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Own.\n", ".codex/x": "" });
    await symlink(join(dir, ".claude/CLAUDE.md"), join(dir, ".codex/AGENTS.md"));
    const p = await planCodex(nothing, dir, {}, list);
    expect(p.changes.some((c) => c.path === ".codex/AGENTS.md")).toBe(false);
    for (const f of list) expect(everything(p)).toContain(`- ${f.text}\n`);
  });

  it("test_r24_skills_linked_to_claude_codes", async () => {
    const dir = await home({ ".claude/skills/a/SKILL.md": skill("a"), ".agents/x": "" });
    await symlink(join(dir, ".claude/skills"), join(dir, ".agents/skills"));
    const p = await planCodex(nothing, dir, {}, list);
    expect(p.changes.map((c) => c.path)).toEqual([".codex/AGENTS.md"]);
    expect(everything(p)).toContain("- PERSONALTEXT one\n");
    expect(everything(p)).not.toContain("about-me");
    expect(p.leftOut.some((l) => l.item === "1 fact about you")).toBe(true);
  });

  it("test_r24_a_folder_of_that_name_without_a_main_file", async () => {
    const p = await planCodex(nothing, await home({ ".agents/skills/about-me/mine.txt": "x" }), {}, list);
    expect(everything(p)).toContain("- PERSONALTEXT two\n");
    expect(p.changes.some((c) => c.path.startsWith(".agents/skills/about-me/"))).toBe(false);
  });
});

describe("claude-code-to-codex, H11 and H12: the limit and completeness, checked harder", () => {
  it("test_r24_the_limit_holds_with_windows_line_ends", async () => {
    const list = Array.from({ length: 900 }, (_, i) => fact(String(i), `Rule ${i}`, { kind: "instruction" }));
    const p = await planCodex(nothing, await home({ ".codex/AGENTS.md": "Mine.\r\n" }), {}, list);
    const agents = p.changes.find((c) => c.path === ".codex/AGENTS.md")?.after ?? new Uint8Array();
    const part = /<!-- hermitcrab:about:start -->[\s\S]*<!-- hermitcrab:about:end [0-9a-f]+ -->/.exec(text(agents))?.[0] ?? "";
    expect(part).toContain("\r\n");
    expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(BLOCK_LIMIT);
    expect(part.length).toBeGreaterThan(BLOCK_LIMIT * 0.8);
  });

  it("test_r24_property_every_fact_arrives_whole_exactly_once", async () => {
    const words = fc.string({ unit: fc.constantFrom("a", "b", " ", "\n", "é", "漢", "- ", "#"), minLength: 1, maxLength: 700 }).map((t) => t.trim()).filter(Boolean);
    const kind = fc.constantFrom("instruction", "preference", "fact", "note", "person", "lesson", "project") as fc.Arbitrary<Fact["kind"]>;
    await fc.assert(fc.property(fc.array(fc.tuple(words, kind, fc.constantFrom("all", "project:x", "project:y")), { maxLength: 25 }), (list) => {
      const all = list.map(([t, k, scope], i) => fact(String(i), `<${i}>${t}</${i}>`, { kind: k, scope }));
      const { block, files } = writeAbout(all, "about-me");
      const out = [block, ...[...files.values()].map((f) => text(f.bytes))].join("\n").replace(/\n {2}/g, "\n");
      for (const f of all) expect(out.split(`- ${f.text}\n`)).toHaveLength(2);
    }), { seed: 21, numRuns: 150 });
  });
});
