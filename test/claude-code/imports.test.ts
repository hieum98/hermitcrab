import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { inlineImports } from "../../src/connectors/claude-code/imports.ts";
import { collectClaudeCode } from "../../src/connectors/claude-code/collect.ts";
import { home, text, type Tree } from "../helpers/homes.ts";

const run = async (tree: Tree) => {
  const dir = await home(tree);
  return inlineImports(join(dir, ".claude/CLAUDE.md"), dir);
};

describe("claude-code-to-codex, R5: @path lines", () => {
  it("test_r5_text_takes_the_lines_place_in_order", async () => {
    const got = await run({ ".claude/CLAUDE.md": "one\n@two.md\nfour\n", ".claude/two.md": "two\n@sub/three.md\n", ".claude/sub/three.md": "three\n" });
    expect(got.text).toBe("one\ntwo\nthree\nfour\n");
    expect(got.leftOut).toEqual([]);
  });

  it("test_r5_home_paths_work", async () => {
    const got = await run({ ".claude/CLAUDE.md": "@~/notes/me.md\n", "notes/me.md": "from notes\n" });
    expect(got.text).toBe("from notes\n");
  });

  it("test_r5_a_loop_stops_and_text_arrives_once", async () => {
    const got = await run({ ".claude/CLAUDE.md": "a\n@b.md\n", ".claude/b.md": "b\n@CLAUDE.md\n" });
    expect(got.text.match(/^a$/gm)).toHaveLength(1);
    expect(got.text.match(/^b$/gm)).toHaveLength(1);
  });

  it("test_r5_four_levels_deep_and_no_further", async () => {
    const got = await run({
      ".claude/CLAUDE.md": "@1.md\n", ".claude/1.md": "L1\n@2.md\n", ".claude/2.md": "L2\n@3.md\n",
      ".claude/3.md": "L3\n@4.md\n", ".claude/4.md": "L4\n@5.md\n", ".claude/5.md": "L5\n",
    });
    expect(got.text).toContain("L4");
    expect(got.text).not.toContain("L5");
    expect(got.leftOut.some((l) => l.item.includes("5.md"))).toBe(true);
  });

  it("test_r5_missing_file_keeps_the_line_and_is_reported", async () => {
    const got = await run({ ".claude/CLAUDE.md": "x\n@gone.md\n" });
    expect(got.text).toBe("x\n@gone.md\n");
    expect(got.leftOut[0]?.item).toContain("gone.md");
  });

  it("test_r5_code_blocks_are_left_alone", async () => {
    const got = await run({ ".claude/CLAUDE.md": "```\n@two.md\n```\nuse `@two.md` here\n", ".claude/two.md": "TWO\n" });
    expect(got.text).toBe("```\n@two.md\n```\nuse `@two.md` here\n");
  });

  it("test_r5_a_file_named_inside_a_sentence_follows_at_the_end", async () => {
    const got = await run({ ".claude/CLAUDE.md": "See @two.md for more, or ask @alice.\nLast line.\n", ".claude/two.md": "TWO\n" });
    expect(got.text).toBe("See @two.md for more, or ask @alice.\nLast line.\n\nThis is @two.md, named above:\n\nTWO\n");
    expect(got.leftOut).toEqual([]);
  });

  it("test_r5_files_outside_the_home_are_not_read", async () => {
    const other = await home({ "secret.md": "OUTSIDE\n" });
    const dir = await home({ ".claude/CLAUDE.md": `@${other}/secret.md\n@link.md\n`, ".claude/link.md": { link: `${other}/secret.md` } });
    const got = await inlineImports(join(dir, ".claude/CLAUDE.md"), dir);
    expect(got.text).not.toContain("OUTSIDE");
    expect(got.leftOut).toHaveLength(2);
  });

  it("test_r5_collecting_uses_it", async () => {
    const setup = await collectClaudeCode(await home({ ".claude/CLAUDE.md": "one\n@two.md\n", ".claude/two.md": "two\n" }));
    expect(text(setup.files.get("rules/CLAUDE.md")?.bytes)).toContain("one\ntwo\n");
  });
});
