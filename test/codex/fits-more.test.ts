// More lines that do and don't fit Codex.
import { describe, expect, it } from "vitest";
import { findMisfits } from "../../src/connectors/codex/misfits.ts";
import { PORT } from "../helpers/cli.ts";
import { home } from "../helpers/homes.ts";
import { PATH, press } from "../helpers/press.ts";
import { signedIn } from "../helpers/stand-in.ts";

const env = { PATH };
const rule = (text: string) => ({ ".claude/rules/a.md": `${text}\n` });

describe("self-check, lines that don't fit", () => {
  const MODELS = ["gpt-6.3-astra", "gpt-6-sol", "gpt-6-luna"].map((name) => ({ name, about: "" }));
  const find = (text: string, more: Record<string, string> = {}, under?: string) => findMisfits({
    setup: new Map(Object.entries({ "rules/a.md": text, ...more }).map(([path, value]) => [path, { bytes: new TextEncoder().encode(value), executable: false }])),
    facts: under ? [{ id: "f", text: "reading", under, kind: "preference", scope: "all", home: "personal", status: "active", sources: [{ ai: "x", ref: "x", date: "" }], approved: null, updated: "", replaces: [] }] : [],
  }, MODELS, false);

  it.each([
    "Use claude-3-5-sonnet-20241022 for search.", "Use Claude 3.5 Sonnet for search.", "Use claude-3-opus for plans.", "Sonnet handles the reading.", "Start a Sonnet-powered helper.",
    "Read /home/ada/.claude/CLAUDE.md first.", "Read /Users/ada/.claude/CLAUDE.md first.",
  ])("test_r6_found: %s", (line) => {
    const [got] = find(line);
    expect(got?.line).toBe(line);
    expect(got?.fixes[0]?.to).not.toMatch(/sonnet|opus|\.claude/i);
  });

  it.each(["Convert audio to Opus at 96 kbps.", "Keep CLAUDE.md and AGENTS.md in sync.", "Number the movements: opus 27 comes first.", "Haiku has three lines and 17 syllables."])("test_r6_not_found: %s", (line) => expect(find(line)).toEqual([]));

  it("test_r6_other_places", () => {
    expect(find("x", { "commands/fix.md": "---\ndescription: d\n---\nGo.\n", "rules/b.md": "See ~/.claude/commands/fix.md for that." })[0]?.fixes[0]?.to).toBe("See ~/.agents/skills/fix for that.");
    expect(find("x", { "skills/s/SKILL.md": "---\nname: s\ndescription: Searches with a Sonnet subagent\n---\nGo.\n" })).toHaveLength(1);
    expect(find("x", {}, "Use Sonnet subagents for")).toHaveLength(1);
  });

  it("test_r6_a_fence_inside_a_fence", () => {
    expect(find("````md\n```js\nx\n```\n````\nUse haiku for small lookups.\n").map((m) => m.line)).toEqual(["Use haiku for small lookups."]);
    expect(find("```\n~~~\nUse haiku for x.\n```\nUse haiku for small lookups.\n").map((m) => m.line)).toEqual(["Use haiku for small lookups."]);
  });

  it("test_r8_a_fix_with_a_model_codex_lacks_is_dropped", async () => {
    const line = "- Post it to the team board.";
    const dir = await home(rule(line));
    const { env } = await signedIn(dir, () => ({ findings: [{ line, why: "No board.", fixes: ["- Ask Opus 5.6 to post it.", "- Use gemini-3-pro to post it.", "- Use GPT 99 Dream for it.", "- Say \u202eit."] }] }));
    const got = await press(PORT, dir, ["y", "n"], { env });
    expect(got.asked[1]?.question).toBeDefined();
    expect(got.said).not.toMatch(/Opus 5\.6|gemini|GPT 99|Say/);
  });

  it("test_r10_a_change_in_a_long_line_is_shown", async () => {
    const got = await press(`${PORT} --dry-run`, await home(rule(`- ${"word ".repeat(120)}and search with a Sonnet subagent.`)), [], { env });
    expect(got.said).toMatch(/- .*Sonnet subagent/);
    expect(got.said).toMatch(/\+ .*gpt-6-luna` subagent/);
  });
});
