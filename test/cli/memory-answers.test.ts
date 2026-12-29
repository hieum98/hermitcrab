// An answer about a line of memory holds in later runs.
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Fact } from "../../src/core/types.ts";
import { localStore } from "../../src/stores/local.ts";
import { about, crab, facts, memoryFolder, saved, store, withMemory } from "../helpers/cli.ts";
import { fill, home, KEY } from "../helpers/homes.ts";

const elsewhere = async (dir: string, change: (fact: Fact) => Fact) => {
  const now = await saved(dir);
  await store(dir).write({ ...now, facts: now.facts.map(change) }, now.version);
};
const memory = (dir: string, files: Record<string, string>) => fill(dir, Object.fromEntries(Object.entries(files).map(([name, text]) => [`${memoryFolder(dir)}/${name}`, text])));
const projectNote = (...bullets: string[]) => about(...bullets).replace("type: user", "type: project");

describe("claude-code-to-codex, I3, I4, I9: an answer holds", () => {
  const first = "Prefers short answers with an example at the end";
  const close = "Prefers short answers with one example at the end";

  it("test_r27_a_fact_in_a_question_is_not_also_called_removed", async () => {
    const dir = await withMemory({}, first);
    await crab("push", dir);
    await rm(join(dir, memoryFolder(dir), "me.md"));
    await memory(dir, { "other.md": about(close) });
    const got = await crab("push", dir, [[/What should stay/, "o"]]);
    expect(got.said).not.toMatch(/Removed on this computer/);
    expect(await facts(dir)).toEqual([first]);
    expect((await crab("push", dir, [])).asked).toEqual([]);
  });

  it("test_r27_what_the_user_chose_is_not_called_removed_next_time", async () => {
    for (const key of ["o", "b", "n"]) {
      const dir = await withMemory({}, "Prefers tabs over spaces in code");
      await crab("push", dir);
      await elsewhere(dir, (f) => ({ ...f, text: "Prefers tabs over spaces in all code" }));
      await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs over spaces in Go code") });
      await crab("push", dir, [[/What should stay/, key]]);
      expect([key, (await crab("push", dir, [])).asked]).toEqual([key, []]);
    }
  });

  it("test_r27_going_back_to_an_earlier_text_shows", async () => {
    const dir = await withMemory({}, "Works at Acme as a compiler engineer");
    await crab("push", dir);
    await memory(dir, { "more.md": about("Works at Globex as a compiler engineer") });
    await crab("push", dir, [[/What should stay/, "n"]]);
    expect(await facts(dir)).toEqual(["Works at Globex as a compiler engineer"]);
    await rm(join(dir, memoryFolder(dir), "more.md"));
    const got = await crab("push", dir, [[/What should stay/, "n"], [/save all/, "a"], [/Removed/, "k"]]);
    expect(got.said).toContain("Works at Acme");
    expect(await facts(dir)).toContain("Works at Acme as a compiler engineer");
  });
});

describe("claude-code-to-codex, I8, I10, I15: one fact in several places", () => {
  it("test_r30_the_same_text_for_all_and_for_a_project", async () => {
    for (let i = 0; i < 6; i++) {
      const dir = await withMemory({}, "Prefers tabs");
      await memory(dir, { "p.md": projectNote("Prefers tabs", "Uses pnpm") });
      await crab("push", dir);
      for (let n = 0; n < 2; n++) expect((await crab("push", dir, [])).asked).toEqual([]);
      expect((await facts(dir)).filter((t) => t === "Prefers tabs")).toHaveLength(1);
    }
  });

  it("test_r30_a_renamed_file_and_then_an_edit_is_one_change", async () => {
    const dir = await withMemory({}, "Prefers tabs over spaces in code", "Has a dog");
    await crab("push", dir);
    const folder = join(dir, memoryFolder(dir));
    await rename(join(folder, "me.md"), join(folder, "user.md"));
    expect((await crab("push", dir, [])).asked).toEqual([]);
    await memory(dir, { "user.md": about("Prefers two spaces over tabs in code", "Has a dog") });
    const got = await crab("push", dir);
    expect(got.asked).toEqual([expect.stringMatching(/Changed in memory/)]);
  });

  it("test_r32_a_moved_line_that_gets_a_key_is_not_taken_for_removed", async () => {
    const dir = await withMemory({}, "The build runs on Fridays", "Has a dog");
    await crab("push", dir);
    await memory(dir, { "me.md": about("Has a dog", "The build runs on Fridays") });
    await crab("push", dir, []);
    await memory(dir, { "me.md": about("Has a dog", `The build runs on Fridays with ${KEY}`) });
    expect((await crab("push", dir, [])).asked).toEqual([]);
  });

  it("test_r18_one_fact_added_on_two_computers_is_one", async () => {
    const at = localStore(await home());
    const one = (id: string, ref: string): Fact => ({ id, text: "Prefers tabs", kind: "preference", scope: "all", home: "personal", status: "active", sources: [{ ai: "claude-code", ref, date: "2026-12-22" }], approved: "2026-12-22", updated: "2026-12-22", replaces: [] });
    const base = await at.write({ setup: new Map(), keys: [], facts: [] }, { general: [], personal: [] });
    await at.write({ setup: new Map(), keys: [], facts: [one("b", "x#0")] }, base);
    await at.write({ setup: new Map(), keys: [], facts: [{ ...one("a", "y#0"), text: "prefers tabs." }] }, base);
    const got = await at.read();
    expect(got.facts.map((f) => [f.id, f.sources.length])).toEqual([["a", 2]]);
  });
});
