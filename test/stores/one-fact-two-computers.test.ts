// Two computers that edit one fact.
import { describe, expect, it } from "vitest";
import type { Fact } from "../../src/core/types.ts";
import { localStore } from "../../src/stores/local.ts";
import { home } from "../helpers/homes.ts";

const today = "2026-12-22";
const src = { ai: "claude-code", ref: "a#0", date: today };
const fact = (id: string, t: string, more: Partial<Fact> = {}): Fact => ({ id, text: t, kind: "preference", scope: "all", home: "personal", status: "active", sources: [src], approved: today, updated: today, replaces: [], ...more });

describe("claude-code-to-codex, H8: two computers edit one fact in different ways", () => {
  const none = { general: [], personal: [] };
  const only = (...list: Fact[]) => ({ setup: new Map(), keys: [], facts: list });
  it("test_r20_edits_of_different_fields_are_joined", async () => {
    const store = localStore(await home());
    const one = fact("1", "Uses pnpm");
    const base = await store.write(only(one), none);
    await store.write(only({ ...one, scope: "project:app", updated: "2026-12-23" }), base);
    await store.write(only({ ...one, sources: [src, { ...src, ref: "b#0" }] }), base);
    const got = await store.read();
    expect(got.facts.map((f) => [f.scope, f.sources.length, f.updated])).toEqual([["project:app", 2, "2026-12-23"]]);
    expect(got.factClashes).toBeUndefined();
  });

  it("test_r20_a_moved_and_a_corrected_lesson_clash", async () => {
    const store = localStore(await home());
    const lesson = fact("1", "Mocks are fine", { kind: "lesson", home: "general" });
    const base = await store.write(only(lesson), none);
    await store.write(only({ ...lesson, home: "personal" }), base);
    await store.write(only({ ...lesson, text: "Mocks are not fine" }), base);
    const got = await store.read();
    expect(got.factClashes?.map((c) => c.map((f) => f.text).sort())).toEqual([["Mocks are fine", "Mocks are not fine"]]);
    expect(got.facts.map((f) => f.home)).toEqual(["personal"]);
  });
});
