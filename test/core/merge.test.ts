import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { mergeSetup, type Files, type Merged } from "../../src/core/merge.ts";
import type { SetupEntry } from "../../src/core/types.ts";
import { combineText } from "../../src/machine/combine.ts";
import { text } from "../helpers/homes.ts";

const entry = (t: string, executable = false): SetupEntry => ({ bytes: new TextEncoder().encode(t), executable });
const files = (all: Record<string, string>): Files => new Map(Object.entries(all).map(([k, v]) => [k, entry(v)]));
const run = async (last: Record<string, string> | null, here: Record<string, string>, store: Record<string, string>, unread: string[] = []) =>
  mergeSetup(last && files(last), files(here), files(store), combineText, unread);
const show = (m: Merged[]) => m.map((x) => [x.path, x.kind, x.result ? text(x.result.bytes) : null, x.ask]);

describe("claude-code-to-codex, R19: the design's merge table", () => {
  it.each([
    ["changed here", { a: "1" }, { a: "2" }, { a: "1" }, ["a", "changed", "2", false]],
    ["changed in the store", { a: "1" }, { a: "1" }, { a: "2" }, ["a", "from-store", "2", false]],
    ["new here", {}, { a: "1" }, {}, ["a", "new", "1", false]],
    ["new in the store", {}, {}, { a: "1" }, ["a", "from-store", "1", false]],
    ["removed here", { a: "1" }, {}, { a: "1" }, ["a", "removed-here", "1", true]],
    ["removed here, changed in the store", { a: "1" }, {}, { a: "2" }, ["a", "removed-here", "2", true]],
    ["removed in the store", { a: "1" }, { a: "1" }, {}, ["a", "removed-in-store", null, false]],
    ["removed in the store, changed here", { a: "1" }, { a: "2" }, {}, ["a", "clash", null, true]],
  ])("test_r19_%s", async (_name, last, here, store, expected) => {
    expect(show(await run(last, here, store))).toEqual([expected]);
  });

  it("test_r19_nothing_to_do", async () => {
    expect(await run({ a: "1" }, { a: "2" }, { a: "2" })).toEqual([]);
    expect(await run({ a: "1" }, {}, {})).toEqual([]);
    expect(await run(null, { a: "1" }, { a: "1" })).toEqual([]);
    expect(await run({ a: "1" }, { a: "2" }, { a: "1" })).toHaveLength(1); // so an empty answer above means something
  });

  it("test_r19_edits_that_do_not_overlap_are_combined", async () => {
    const last = "one\ntwo\nthree\nfour\nfive\n";
    const got = await run({ a: last }, { a: last.replace("one", "ONE") }, { a: last.replace("five", "FIVE") });
    expect(show(got)).toEqual([["a", "combined", "ONE\ntwo\nthree\nfour\nFIVE\n", false]]);
  });

  it("test_r19_edits_that_overlap_go_to_the_user_without_marks", async () => {
    const got = await run({ a: "one\n" }, { a: "two\n" }, { a: "three\n" });
    expect(got[0]?.kind).toBe("clash");
    expect(got[0]?.ask).toBe(true);
    expect([text(got[0]?.here?.bytes), text(got[0]?.store?.bytes), text(got[0]?.result?.bytes)]).toEqual(["two\n", "three\n", "three\n"]);
    expect(JSON.stringify(show(got))).not.toMatch(/<<<<|>>>>/);
  });

  it("test_r19_files_that_are_not_text_are_never_combined", async () => {
    const bytes = (...b: number[]) => new Map([["a", { bytes: new Uint8Array([0, 255, ...b]), executable: false }]]);
    const got = await mergeSetup(bytes(1, 10, 2, 10, 3), bytes(9, 10, 2, 10, 3), bytes(1, 10, 2, 10, 9), combineText);
    expect(got[0]?.kind).toBe("clash");
  });

  it("test_r19_a_new_computer_that_differs_asks", async () => {
    expect(show(await run(null, { a: "1", b: "x" }, { a: "2", c: "y" }))).toEqual([["a", "differs", "2", true], ["b", "new", "x", false], ["c", "from-store", "y", false]]);
  });

  it("test_r19_only_the_right_to_run_changed", async () => {
    const one = (x: boolean) => new Map([["a", entry("1", x)]]);
    expect((await mergeSetup(one(false), one(true), one(false), combineText)).map((m) => [m.kind, m.result?.executable])).toEqual([["changed", true]]);
  });

  it("test_r19_what_could_not_be_read_is_not_removed", async () => {
    const all = { "rules/a.md": "1", "skills/s/SKILL.md": "2", "skills/t/SKILL.md": "3" };
    expect(show(await run(all, {}, all, ["rules/a.md", "skills/s/"]))).toEqual([["skills/t/SKILL.md", "removed-here", "3", true]]);
  });

  it("test_r19_property_mirror_and_rest", async () => {
    const side = fc.dictionary(fc.constantFrom("a", "b", "c"), fc.constantFrom("1\n", "2\n", "1\nx\ny\nz\n", "1\nx\ny\nZ\n", "0\nx\ny\nz\n"), { noNullPrototype: true });
    await fc.assert(fc.asyncProperty(side, side, side, async (last, one, two) => {
      expect(await run(one, one, one)).toEqual([]);
      const ab = new Map((await run(last, one, two)).map((m) => [m.path, m]));
      const ba = new Map((await run(last, two, one)).map((m) => [m.path, m]));
      const mirror: Record<string, string[]> = { new: ["from-store"], changed: ["from-store"], "from-store": ["new", "changed"], combined: ["combined"], clash: ["clash", "removed-here"], "removed-here": ["removed-in-store", "clash"], "removed-in-store": ["removed-here"], differs: ["differs"] };
      expect([...ab.keys()].sort()).toEqual([...ba.keys()].sort());
      const differ = (["a", "b", "c"] as const).filter((p) => one[p] !== two[p]);
      expect([...ab.keys()].sort()).toEqual(differ);
      for (const [path, m] of ab) expect(mirror[m.kind]).toContain(ba.get(path)?.kind);
      for (const m of ab.values()) if (m.kind === "combined") expect(text(m.result?.bytes)).toBe(text(ba.get(m.path)?.result?.bytes));
    }), { seed: 4, numRuns: 60 });
  });
});
