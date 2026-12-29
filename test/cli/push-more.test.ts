import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Fact } from "../../src/core/types.ts";
import { about, crab, facts, memoryFolder, PORT, saved, store, withMemory, YES } from "../helpers/cli.ts";
import { fill, home, KEY } from "../helpers/homes.ts";

/** Changes the store the way another computer would. */
const elsewhere = async (dir: string, change: (fact: Fact) => Fact) => {
  const now = await saved(dir);
  await store(dir).write({ ...now, facts: now.facts.map(change) }, now.version);
};

describe("claude-code-to-codex, R27 and R32: what the first tests left open", () => {
  it("test_r32_the_line_is_the_one_in_the_users_own_file", async () => {
    const dir = await home({ ".claude/rules/a.md": `---\npaths: ["*.py"]\n---\nOne.\nTwo ${KEY}\n`, ".claude/rules/b.md": "@more.md\n", ".claude/rules/more.md": "x\n", ".claude/rules/c.md": "@~/far.md\n", "far.md": `Key ${KEY}\n` });
    const got = await crab("push", dir);
    expect(got.said).toMatch(/rule a, line 5:/);
    expect(got.said).toMatch(/rule c, or a file it pulls in:/);
  });

  it("test_r32_a_memory_line_held_back_is_not_taken_for_removed", async () => {
    const dir = await withMemory({}, "The build runs on Fridays", "Has a dog");
    await crab("push", dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about(`The build runs on Fridays with ${KEY}`, "Has a dog") });
    expect(await crab("push", dir, [])).toMatchObject({ code: 0, asked: [] });
    expect(await facts(dir)).toEqual(["Has a dog", "The build runs on Fridays"]);
  });

  it("test_r27_a_fact_edited_elsewhere_is_not_set_back_by_an_old_file_here", async () => {
    const dir = await withMemory({}, "Prefers tabs", "Has a dog");
    await crab("push", dir);
    await elsewhere(dir, (f) => (f.text === "Prefers tabs" ? { ...f, text: "Likes four spaces best of all" } : f));
    expect(await crab("push", dir, [])).toMatchObject({ code: 0, asked: [] });
    await elsewhere(dir, (f) => (f.text === "Has a dog" ? { ...f, status: "retired" } : f));
    expect(await crab("push", dir, [])).toMatchObject({ code: 0, asked: [] });
    expect(await facts(dir)).toEqual(["Likes four spaces best of all"]);
  });

  it("test_r27_a_fact_edited_here_and_elsewhere_is_for_the_user", async () => {
    const dir = await withMemory({}, "Prefers tabs over spaces in code");
    await crab("push", dir);
    await elsewhere(dir, (f) => ({ ...f, text: "Prefers tabs over spaces in all code" }));
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs over spaces in Go code") });
    const got = await crab("push", dir, [[/What should stay/, "n"]]);
    expect(got.asked).toHaveLength(1);
    expect(await facts(dir)).toEqual(["Prefers tabs over spaces in Go code"]);
    expect((await crab("push", dir, [])).asked).toEqual([]);
  });

  it("test_r24_facts_of_one_day_keep_the_order_of_the_users_file", async () => {
    const list = ["Prefers tabs", "Prefers a dark screen", "Prefers short names", "Prefers coffee", "Prefers plain words", "Prefers trains"];
    const dir = await withMemory({}, ...list);
    await crab(PORT, dir, YES);
    const agents = await readFile(join(dir, ".codex/AGENTS.md"), "utf8");
    expect(agents.split("\n").filter((l) => l.startsWith("- "))).toEqual(list.map((t) => `- ${t}`));
  });
});
