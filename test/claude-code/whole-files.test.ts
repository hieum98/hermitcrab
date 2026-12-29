// CLAUDE.md and AGENTS.md are read and carried whole.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { inlineImports } from "../../src/connectors/claude-code/imports.ts";
import { crab, PORT, withMemory } from "../helpers/cli.ts";
import { fill, home } from "../helpers/homes.ts";
import { whatCodexSees } from "../helpers/real-codex.ts";

const seen = (all: string, lines: string[]) => {
  const have = new Set(all.split("\n").map((line) => line.trim()));
  return lines.filter((line) => !have.has(line));
};

describe("claude-code-to-codex, R5 and R25: both files whole", () => {
  const block = (name: string, n: number) => Array.from({ length: n }, (_, i) => `${name} rule ${i}: explain step ${i} before you change anything in this part.`);

  it("test_r25_a_very_long_claude_md_arrives_whole_in_the_real_codex", async () => {
    const [main, line, sentence, deep, rule] = [block("Main", 1600), block("Line", 500), block("Sentence", 500), block("Deep", 300), block("Extra", 300)];
    const dir = await withMemory({
      ".claude/CLAUDE.md": `${main.slice(0, 800).join("\n")}\n@line.md\nSee @docs/sentence.md for the rest.\n${main.slice(800).join("\n")}\n`,
      ".claude/line.md": `${line.join("\n")}\n@deep.md\n`, ".claude/deep.md": `${deep.join("\n")}\n`, ".claude/docs/sentence.md": `${sentence.join("\n")}\n`, ".claude/rules/extra.md": `${rule.join("\n")}\n`,
      ".codex/AGENTS.md": `${block("Mine", 700).join("\n")}\n`, "work/AGENTS.md": "The project's own rule.\n",
    }, "Prefers tabs");
    const got = await crab(PORT, dir);
    const all = [...block("Mine", 700), ...main, ...line, ...sentence, ...deep, ...rule];
    const agents = await readFile(join(dir, ".codex/AGENTS.md"), "utf8");
    expect(agents.length).toBeGreaterThan(200_000);
    expect(seen(agents, all)).toEqual([]);
    expect(got.said).toMatch(/AGENTS\.md: It would be \d+ KB\. Codex reads all of it/);
    const codex = await whatCodexSees(dir);
    expect(seen(codex, all)).toEqual([]);
    expect(codex).toContain("- Prefers tabs");
    expect(codex).toContain("The project's own rule.");
  });

  it("test_r5_named_files_keep_their_shape", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Commands stand in @~/package.json and the style in (@style.md). Mail a@style.md.\n", "package.json": '{\n  "scripts": {}\n}\n', ".claude/style.md": "---\npaths: x\n---\nShort names. See @deeper.md too.\n", ".claude/deeper.md": "Deeper.\n" });
    const got = await inlineImports(join(dir, ".claude/CLAUDE.md"), dir);
    expect(got.text).toBe('Commands stand in @~/package.json and the style in (@style.md). Mail a@style.md.\n\nThis is @~/package.json, named above:\n\n```\n{\n  "scripts": {}\n}\n```\n\nThis is @style.md, named above:\n\nShort names. See @deeper.md too.\n\nThis is @deeper.md, named above:\n\nDeeper.\n');
    expect(got.leftOut).toEqual([]);
  });

  it("test_r5_a_named_file_arrives_once_and_a_loop_stops", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "See @a.md and again @a.md.\n@b.md\n", ".claude/a.md": "A, see @CLAUDE.md and @b.md.\n", ".claude/b.md": "B.\n" });
    const got = await inlineImports(join(dir, ".claude/CLAUDE.md"), dir);
    expect(got.text.match(/^A, see/gm)).toHaveLength(1);
    expect(got.text.match(/^B\.$/gm)).toHaveLength(1);
  });

  it("test_r5_a_named_file_that_cannot_be_read_is_listed", async () => {
    const other = await home({ "x.md": "OUTSIDE\n" });
    const dir = await home({ ".claude/CLAUDE.md": `See @${other}/x.md and @pic.bin here.\n` });
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(dir, ".claude/pic.bin"), Buffer.from([0xff, 0xfe, 0x00, 0x81]));
    const got = await inlineImports(join(dir, ".claude/CLAUDE.md"), dir);
    expect(got.text).not.toContain("OUTSIDE");
    expect(got.leftOut.map((l) => l.item).sort()).toEqual([`@${other}/x.md`, "@pic.bin"].sort());
  });

  it("test_r5_a_name_in_code_stays_a_name_but_one_in_a_list_or_a_long_sentence_counts", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "Example:\n\n    see @code.md\n\nRules:\n\n- One\n\n    - see @list.md\n\nA sentence that goes on\n    in @wrapped.md here.\n", ".claude/code.md": "CODE\n", ".claude/list.md": "LIST\n", ".claude/wrapped.md": "WRAPPED\n" });
    const got = await inlineImports(join(dir, ".claude/CLAUDE.md"), dir);
    expect(got.text).not.toContain("CODE");
    expect(got.text).toContain("LIST");
    expect(got.text).toContain("WRAPPED");
  });

  it("test_r5_an_edit_in_a_named_file_shows_as_a_change", async () => {
    const dir = await home({ ".claude/CLAUDE.md": "See @a.md.\n", ".claude/a.md": "Old.\n" });
    await crab("push", dir);
    await fill(dir, { ".claude/a.md": "New.\n" });
    expect((await crab("push", dir)).said).toContain("+ New.");
  });
});
