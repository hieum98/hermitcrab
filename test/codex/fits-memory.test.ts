// Memory reaches Codex word for word.
import * as fc from "fast-check";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fitter } from "../../src/cli/fit.ts";
import type { Job } from "../../src/cli/push.ts";
import type { Contents, Fact } from "../../src/core/types.ts";
import { machine, PORT } from "../helpers/cli.ts";
import { home } from "../helpers/homes.ts";
import { press } from "../helpers/press.ts";
import { quick, quickCodex, typed, withProjects } from "../helpers/projects.ts";

const read = (dir: string, path: string) => readFile(join(dir, path), "utf8").catch(() => "");
const projects = (dir: string) => read(dir, ".agents/skills/about-me/projects.md");
const everything = async (dir: string) => (await Promise.all([".codex/AGENTS.md", ...["SKILL", "facts", "preferences", "projects"].map((n) => `.agents/skills/about-me/${n}.md`)].map((p) => read(dir, p)))).join("\n");
const port = async (dir: string) => press(`${PORT} --yes --no-ai`, dir, [], { env: quick(dir) });
const NOTE = "A world model steers Claude Sonnet 4.5 by naming pitfalls.";
const fact = (text: string, id: string): Fact => ({ id, text, kind: "note", scope: "all", home: "personal", status: "active", sources: [{ ai: "claude-code", ref: `projects/x/memory/a.md#${id}`, date: "2026-12-28" }], approved: "2026-12-28", updated: "2026-12-28", replaces: [] });
const contents = (more: Partial<Contents>): Contents => ({ setup: new Map(), keys: [], facts: [], clashes: [], version: { general: [], personal: [] }, ...more });

describe("real-setup, R1: memory is a record", () => {
  it("test_r1_memory_arrives_word_for_word_and_instructions_still_get_a_fix", async () => {
    const dir = await withProjects({ app: { "papers.md": typed("reference", `- ${NOTE}\n`), "way.md": typed("feedback", "- Read pages through Sonnet subagents, as CLAUDE.md says.\n"), "me.md": typed("user", "- Wrote ~/.claude/CLAUDE.md with Opus 5.\n") } }, { ".claude/CLAUDE.md": "Search with a Sonnet subagent.\n" });
    const got = await port(dir);
    const text = await everything(dir);
    for (const line of [NOTE, "Read pages through Sonnet subagents, as CLAUDE.md says.", "Wrote ~/.claude/CLAUDE.md with Opus 5."]) expect(text).toContain(line);
    expect(text).toContain("Search with a `gpt-6-luna` subagent.");
    expect(got.said).toMatch(/Changed for Codex: +1 line\b/);
  });

  it("test_r1_the_line_is_listed_and_a_fix_can_still_be_picked", async () => {
    const dir = await withProjects({ app: { "papers.md": typed("reference", `- ${NOTE}\n`) } });
    const list = (await press(`${PORT} --dry-run`, dir, [], { env: quick(dir) })).said;
    const number = /^ *(\d+) +memory +-> leave it as it is$/m.exec(list)?.[1] ?? "none";
    expect(list).toContain(NOTE);
    expect(number).toMatch(/^\d+$/);
    await press(`${PORT} --no-ai`, dir, [number, "1", "y"], { env: quick(dir) });
    expect(await projects(dir)).toContain("A world model steers `gpt-6-luna` by naming pitfalls.");
  });

  it("test_r1_property_suggested_answers_never_change_memory", async () => {
    const dir = await home(quickCodex);
    const job = { home: dir, machine: machine(dir), env: quick(dir), now: "2026-12-28T10:00:00Z" } as Job;
    const part = fc.constantFrom("use Sonnet", "Claude Opus 5.6", "`model: haiku`", "WebSearch", "CLAUDE.md", "~/.claude/CLAUDE.md", "ExitPlanMode", "run `/memory`", "a plain word", "\n- and", "\"sonnet\"");
    const fit = fitter(job);
    await fc.assert(fc.asyncProperty(fc.array(fc.array(part, { minLength: 1, maxLength: 6 }).map((parts) => parts.join(" ")), { minLength: 1, maxLength: 5 }), async (texts) => {
      const stored = contents({ facts: texts.map((text, n) => fact(text, String(n))) });
      expect((await fit.fit(stored, new Map())).given.facts.map((f) => f.text)).toEqual(texts);
    }), { seed: 28, numRuns: 100 });
  });
});
