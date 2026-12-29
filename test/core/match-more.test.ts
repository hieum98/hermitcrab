// Matching facts that are close.
import { describe, expect, it } from "vitest";
import { matchFacts } from "../../src/core/match.ts";
import type { Fact, Found } from "../../src/core/types.ts";

const src = (ref: string) => ({ ai: "claude-code", ref, date: "2026-12-22" });
const fact = (id: string, t: string, more: Partial<Fact> = {}): Fact => ({ id, text: t, kind: "preference", scope: "all", home: "personal", status: "active", sources: [src("a.md#0")], approved: "2026-12-22", updated: "2026-12-22", replaces: [], ...more });
const found = (t: string, ref = "b.md#0", more: Partial<Found> = {}): Found => ({ text: t, kind: "preference", scope: "all", source: src(ref), ...more });

describe("claude-code-to-codex, G4 and G12: matching facts", () => {
  it("test_r18_the_specs_examples", () => {
    const tabs = matchFacts([found("User prefers tabs.")], [fact("1", "I prefer tabs")]);
    expect([...tabs.pairs, ...tabs.same].map((x) => x.fact.id)).toEqual(["1"]);
    const work = matchFacts([found("Works at B")], [fact("1", "Works at A")]);
    expect(work.pairs.map((x) => [x.fact.text, x.found.text])).toEqual([["Works at A", "Works at B"]]);
    expect(matchFacts([found("I prefer short answers in English")], [fact("1", "User prefers short answers")]).pairs).toHaveLength(1);
    expect(matchFacts([found("Likes tea")], [fact("1", "Has a dog")]).fresh).toHaveLength(1);
  });

  it("test_r18_gone_only_when_every_place_was_read_and_none_has_it", () => {
    const both = fact("1", "In two files", { sources: [src("a.md#0"), src("b.md#0")] });
    const one = fact("2", "In a deleted file", { sources: [src("deleted.md#0")] });
    const read = (names: string[]) => (source: { ref: string }) => names.includes(source.ref.replace(/#.*/, ""));
    expect(matchFacts([], [both, one], read(["a.md", "deleted.md"])).gone.map((f) => f.id)).toEqual(["2"]);
    expect(matchFacts([], [both, one], read(["a.md", "b.md"])).gone.map((f) => f.id)).toEqual(["1"]);
    expect(matchFacts([], [both, one], read([])).gone).toEqual([]);
  });
});
