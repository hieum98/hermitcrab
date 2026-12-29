import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { matchFacts, tidy } from "../../src/core/match.ts";
import type { Fact, Found } from "../../src/core/types.ts";

let n = 0;
const fact = (text: string, more: Partial<Fact> = {}, ref = "a.md#0"): Fact => ({
  id: `f${n++}`, text, kind: "preference", scope: "all", home: "personal", status: "active",
  sources: [{ ai: "claude-code", ref, date: "2026-12-01" }], approved: "2026-12-01", updated: "2026-12-01", replaces: [], ...more,
});
const found = (text: string, ref = "b.md#0", more: Partial<Found> = {}): Found => ({ text, kind: "preference", scope: "all", source: { ai: "claude-code", ref, date: "2026-12-22" }, ...more });
const texts = (list: { found: Found }[]) => list.map((x) => x.found.text);

describe("claude-code-to-codex, R18: matching facts", () => {
  it.each([["I prefer tabs", "prefer tabs"], ["User prefers tabs.", "prefers tabs"], ["The user  Prefers\nTabs!", "prefers tabs"], ["Ｆull width…", "full width"], ["Is it so?", "is it so"]])("test_r18_tidy_%s", (text, tidied) => {
    expect(tidy(text)).toBe(tidied);
  });

  it("test_r18_rejected_before_is_hidden", () => {
    const got = matchFacts([found("Likes tea.")], [fact("likes tea", { status: "rejected" })]);
    expect(got.hidden).toHaveLength(1);
    expect(got.fresh).toEqual([]);
  });

  it("test_r18_same_text_adds_the_source", () => {
    const saved = fact("Prefers tabs over spaces");
    const got = matchFacts([found("the user prefers  tabs over spaces.")], [saved]);
    expect(got.same.map((s) => s.fact.id)).toEqual([saved.id]);
    expect([...got.fresh, ...got.pairs, ...got.updates]).toEqual([]);
  });

  it("test_r18_same_place_new_text_is_an_update", () => {
    const saved = fact("Works at A", {}, "me.md#2");
    const got = matchFacts([found("Lives in Oslo now", "me.md#2")], [saved]);
    expect(got.updates.map((u) => [u.fact.id, u.found.text])).toEqual([[saved.id, "Lives in Oslo now"]]);
  });

  it("test_r18_a_new_first_line_does_not_make_every_line_an_update", () => {
    const saved = [fact("One thing here", {}, "me.md#0"), fact("Another thing there", {}, "me.md#1")];
    const got = matchFacts([found("Brand new line", "me.md#0"), found("One thing here", "me.md#1"), found("Another thing there", "me.md#2")], saved);
    expect(got.same).toHaveLength(2);
    expect(got.updates).toEqual([]);
    expect(got.fresh.map((f) => f.text)).toEqual(["Brand new line"]);
  });

  it("test_r18_an_edited_line_that_moved_is_still_an_update", () => {
    const saved = [fact("Gone soon entirely", {}, "me.md#0"), fact("Runs the tests with npm test", {}, "me.md#1")];
    const got = matchFacts([found("Runs the tests with pnpm test", "me.md#0")], saved);
    expect(got.updates.map((u) => u.fact.id)).toEqual([saved[1]?.id]);
    expect(got.gone.map((f) => f.id)).toEqual([saved[0]?.id]);
  });

  it("test_r18_similar_text_is_shown_as_a_pair", () => {
    const saved = fact("Always writes commit messages in English");
    const got = matchFacts([found("Writes commit messages in English always please")], [saved]);
    expect(texts(got.pairs)).toHaveLength(1);
    expect(matchFacts([found("Writes tests")], [fact("Writes commit messages in English")]).pairs).toEqual([]);
    expect(matchFacts([found("Always writes commit messages in English please", "b.md#0", { kind: "note" })], [saved]).pairs).toEqual([]);
  });

  it("test_r18_facts_that_disagree_both_show", () => {
    const got = matchFacts([found("Works at B")], [fact("Works at A")]);
    expect([...got.pairs.map((p) => p.found), ...got.fresh].map((f) => f.text)).toEqual(["Works at B"]);
    expect(got.same).toEqual([]);
  });

  it("test_r18_the_same_words_in_two_projects_stay_apart", () => {
    const got = matchFacts([found("Uses pnpm here", "b.md#0", { scope: "project:b" })], [fact("Uses pnpm here", { scope: "project:a" })]);
    expect(got.same).toEqual([]);
    expect(matchFacts([found("Uses pnpm here", "b.md#0", { scope: "project:b" })], [fact("Uses pnpm here")]).same).toHaveLength(1);
  });

  it("test_r18_twice_in_one_run_is_one_fact", () => {
    const got = matchFacts([found("Likes tea", "a.md#0"), found("likes tea.", "c.md#4")], []);
    expect(got.fresh.map((f) => f.text)).toEqual(["Likes tea"]);
  });

  it("test_r18_property_every_found_fact_lands_in_exactly_one_group", async () => {
    const words = fc.array(fc.constantFrom("likes", "tea", "coffee", "tabs", "in", "the", "morning", "User", "I"), { minLength: 1, maxLength: 7 }).map((w) => w.join(" "));
    const ref = fc.tuple(fc.constantFrom("a.md", "b.md"), fc.nat(4)).map(([f, i]) => `${f}#${i}`);
    const status = fc.constantFrom("active", "rejected", "retired") as fc.Arbitrary<Fact["status"]>;
    await fc.assert(fc.property(fc.array(fc.tuple(words, ref)), fc.array(fc.tuple(words, ref, status)), (f, s) => {
      const incoming = f.map(([t, r]) => found(t, r));
      const saved = s.map(([t, r, st]) => fact(t, { status: st }, r));
      const got = matchFacts(incoming, saved);
      const landed = [...got.hidden, ...got.fresh, ...[...got.same, ...got.updates, ...got.pairs].map((x) => x.found)];
      const distinct = new Set(incoming.map((x) => tidy(x.text)));
      expect(new Set(landed.map((x) => tidy(x.text)))).toEqual(distinct);
      expect(landed.every((x) => incoming.includes(x))).toBe(true); // the user's own words, untouched
      expect(new Set(got.updates.map((u) => u.fact.id)).size).toBe(got.updates.length);
      expect(got.gone.every((g) => g.status === "active")).toBe(true);
    }), { seed: 2, numRuns: 300 });
  });
});
