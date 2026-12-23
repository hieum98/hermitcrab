// R14 to R19: one list with suggested answers, one yes, own words, --yes and the report.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run, type Choice } from "../../src/cli/run.ts";
import { fill, home, KEY, ordinary, codexHome, snapshot } from "../claude-code-to-codex/homes.ts";
import { facts, machine, memoryFolder, about, PORT, PULL, saved, withMemory } from "../claude-code-to-codex/cli.ts";

/** Presses these keys one after the other. What the user writes stands behind a colon. */
export async function press(command: string, dir: string, keys: string[], more: { interactive?: boolean; env?: NodeJS.ProcessEnv } = {}) {
  const said: string[] = [];
  const asked: { question: string; choices: Choice[] }[] = [];
  const left = [...keys];
  const code = await run(command.split(" "), {
    home: dir, env: { HERMITCRAB_HOME: machine(dir), ...more.env }, platform: "linux", now: new Date("2026-12-22T10:00:00Z"),
    terminal: {
      interactive: more.interactive ?? true,
      say: (text) => void said.push(text),
      ask: async (question, choices) => {
        asked.push({ question, choices });
        said.push(question);
        const key = left.shift();
        if (key === undefined || !choices.some((c) => c.key === key)) throw new Error(`"${key}" isn't an answer to: ${question}\n${choices.map((c) => c.key).join()}`);
        return key;
      },
      write: async (question) => {
        said.push(question);
        const text = left.shift() ?? "";
        if (!text.startsWith(":")) throw new Error(`Expected to write for: ${question}`);
        return text.slice(1);
      },
    },
  });
  expect(left).toEqual([]);
  return { code, said: said.join("\n"), asked };
}
const agents = (dir: string) => readFile(join(dir, ".codex/AGENTS.md"), "utf8");
/** The number that stands in front of a line in the list. */
const numberOf = (said: string, text: string) => new RegExp(`^ *(\\d+)  .*${text}`, "m").exec(said)?.[1] ?? "none";

describe("R14: one list, one yes", () => {
  it("test_r14_a_first_port_takes_one_key", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs", "Has a dog", "Lives by the sea");
    const got = await press(PORT, dir, ["y"]);
    expect(got.code).toBe(0);
    expect(got.asked).toHaveLength(1);
    expect(await facts(dir)).toEqual(["Has a dog", "Lives by the sea", "Prefers tabs"]);
    expect(await agents(dir)).toContain("- Prefers tabs");
    // Everything stood there before the yes.
    const before = got.said.slice(0, got.said.indexOf(got.asked[0]?.question ?? ""));
    for (const text of ["rule git", "skill review", "Prefers tabs", "Has a dog", "~/.codex/AGENTS.md", "npx -y files-mcp"]) expect(before).toContain(text);
  });

  it("test_r14_nothing_is_saved_before_the_yes", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs");
    const before = await snapshot(dir);
    const got = await press(PORT, dir, ["n"]);
    expect(got.code).toBe(0);
    expect(got.said).toMatch(/Nothing was saved or written/);
    expect(await snapshot(dir)).toEqual(before);
    // Enter takes the last choice, and that one changes nothing.
    expect(got.asked[0]?.choices.at(-1)?.key).toBe("n");
  });

  it("test_r14_what_was_removed_stays_in_the_store_as_suggested", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n", ".claude/rules/b.md": "B.\n" }, "Prefers tabs");
    await press(PORT, dir, ["y"]);
    const { rm } = await import("node:fs/promises");
    await rm(join(dir, ".claude/rules/b.md"));
    await fill(dir, { ".claude/rules/a.md": "A, but new.\n" });
    const got = await press(PORT, dir, ["y"]);
    expect(got.said).toMatch(/rule b.*keep/is);
    expect([...(await saved(dir)).setup.keys()]).toEqual(["rules/a.md", "rules/b.md"]);
    expect(await agents(dir)).toContain("A, but new.");
    expect((await press(PORT, dir, [])).said).toMatch(/nothing has changed/i);
  });

  it("test_r14_a_push_takes_one_key_too", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs");
    expect((await press("push", dir, ["y"])).asked).toHaveLength(1);
    expect((await press(PULL, dir, ["y"])).asked).toHaveLength(1);
    expect(await agents(dir)).toContain("- Prefers tabs");
  });
});

describe("R15: change one line", () => {
  it("test_r15_a_number_changes_that_line_alone", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n" }, "Prefers tabs", "Has a dog");
    const look = await press(`${PORT} --dry-run`, dir, []);
    const dog = numberOf(look.said, "Has a dog");
    const got = await press(PORT, dir, [dog, "r", "y"]);
    expect(got.asked).toHaveLength(3);
    expect(await facts(dir)).toEqual(["Prefers tabs"]);
    expect(await facts(dir, "rejected")).toEqual(["Has a dog"]);
    expect(await agents(dir)).not.toContain("Has a dog");
    expect(got.said.slice(got.said.lastIndexOf(got.asked[1]?.question ?? ""))).toMatch(/Has a dog.*never/s);
  });

  it("test_r15_an_answer_can_be_changed_back", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n", ".claude/rules/b.md": "B.\n" });
    const b = numberOf((await press(`${PORT} --dry-run`, dir, [])).said, "rule b");
    const got = await press(PORT, dir, [b, "s", b, "y", "y"]);
    expect(got.code).toBe(0);
    expect(await agents(dir)).toContain("B.");
  });

  it("test_r15_what_is_written_is_what_was_shown_last", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n", ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: S\n---\nS.\n" });
    const n = numberOf((await press(`${PORT} --dry-run`, dir, [])).said, "skill s");
    const got = await press(PORT, dir, [n, "s", "y"]);
    const last = got.said.slice(got.said.lastIndexOf("Codex: "));
    expect(got.said).toMatch(/Codex: 2 files would change[\s\S]*Codex: 1 file would change/);
    expect(last).not.toContain("skills/s");
    await expect(readFile(join(dir, ".agents/skills/s/SKILL.md"))).rejects.toThrow();
  });

  it("test_r15_save_without_writing_to_codex", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n" }, "Prefers tabs");
    expect((await press(PORT, dir, ["o"])).code).toBe(0);
    expect(await facts(dir)).toEqual(["Prefers tabs"]);
    await expect(agents(dir)).rejects.toThrow();
  });

  it("test_r15_going_through_the_groups_and_back_to_the_question", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n" }, "Prefers tabs");
    const got = await press(PORT, dir, ["c", "a", "s", "y"]);
    expect(got.asked.map((a) => a.question)[1]).toMatch(/setup/);
    expect((await saved(dir)).setup.has("rules/a.md")).toBe(true);
    expect(await facts(dir)).toEqual([]);
  });
});

describe("R16: own words", () => {
  const words = async (text: string, bullet = "Prefers tabs", ...then: string[]) => {
    const dir = await withMemory({}, bullet, "Has a dog");
    const n = numberOf((await press(`${PORT} --dry-run`, dir, [])).said, bullet);
    return { dir, got: await press(PORT, dir, [n, "t", `:${text}`, ...then, "y"]) };
  };

  it("test_r16_a_fact_in_own_words_arrives_and_stays", async () => {
    const { dir } = await words("Prefers tabs, four wide,\nin every language");
    expect(await facts(dir)).toEqual(["Has a dog", "Prefers tabs, four wide,\nin every language"]);
    expect(await agents(dir)).toContain("- Prefers tabs, four wide,\n  in every language");
    expect((await press(PORT, dir, [])).said).toMatch(/nothing has changed/i);
    // The line in Claude Code changes: now it's asked about again.
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs, eight wide", "Has a dog") });
    expect((await press(PORT, dir, ["n"])).said).toContain("eight wide");
  });

  it("test_r16_nothing_written_keeps_the_line_as_it_is", async () => {
    const { dir } = await words("  \n ");
    expect(await facts(dir)).toEqual(["Has a dog", "Prefers tabs"]);
  });

  it("test_r16_words_that_hold_a_key_are_refused", async () => {
    const { dir, got } = await words(`Uses ${KEY} at work`, "Prefers tabs", "y"); // asked again, and taken as it stands
    expect(got.said).toMatch(/looks like it holds a key/);
    expect(got.said).not.toContain(KEY);
    expect(await facts(dir)).toEqual(["Has a dog", "Prefers tabs"]);
  });
});

describe("R17 and R18: without a good suggestion, and --yes", () => {
  const twoClose = async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n" }, "Prefers tabs over spaces in code");
    await press("push", dir, ["y"]);
    await fill(dir, { ".claude/rules/a.md": "A new.\n", [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs over spaces in code", "Prefers tabs over spaces in code and text") });
    return dir;
  };

  it("test_r17_two_close_facts_are_asked_about_first", async () => {
    const dir = await twoClose();
    const got = await press(PORT, dir, ["b", "y"]);
    expect(got.asked[0]?.question).toMatch(/What should stay/);
    expect(await facts(dir)).toHaveLength(2);
  });

  it("test_r18_yes_takes_the_suggestions_and_leaves_the_rest_open", async () => {
    const dir = await twoClose();
    const got = await press(`${PORT} --yes`, dir, [], { interactive: false });
    expect(got.code).toBe(2);
    expect(await agents(dir)).toContain("A new.");
    expect(await facts(dir)).toEqual(["Prefers tabs over spaces in code"]);
    expect(got.said).toMatch(/Needs you:[\s\S]*close/);
    expect((await press(PORT, dir, ["b", "y"])).code).toBe(0);
  });

  it("test_r18_yes_on_a_plain_home_does_everything", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
    expect((await press(`${PORT} --yes`, dir, [], { interactive: false })).code).toBe(0);
    expect(await agents(dir)).toContain("- Prefers tabs");
    const before = await snapshot(dir);
    expect((await press(`${PORT} --yes`, dir, [], { interactive: false })).code).toBe(0);
    expect(await snapshot(dir)).toEqual(before);
    expect((await press("undo --yes", dir, [], { interactive: false })).code).toBe(0);
    expect(await agents(dir).catch(() => "")).not.toContain("- Prefers tabs");
  });

  it("test_r18_yes_and_dry_run_only_looks", async () => {
    const dir = await withMemory(ordinary, "Prefers tabs");
    const before = await snapshot(dir);
    expect((await press(`${PORT} --yes --dry-run`, dir, [])).code).toBe(2);
    expect(await snapshot(dir)).toEqual(before);
  });
});

describe("R19: the report", () => {
  it("test_r19_says_what_moved_what_did_not_and_what_needs_the_user", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome, ".claude.json": JSON.stringify({ mcpServers: { gh: { command: "gh-mcp", env: { GITHUB_TOKEN: KEY } } } }), ".claude/settings.json": JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] } }) }, "Prefers tabs", "Has a dog");
    const got = await press(PORT, dir, ["y"]);
    const report = got.said.slice(got.said.lastIndexOf("Report"));
    expect(report).toMatch(/Moved: +.*2 facts/);
    expect(report).toMatch(/Written to Codex: +\d+ files/);
    expect(report).toMatch(/Not moved: +\d+ thing/);
    expect(report).toMatch(/Needs you:[\s\S]*GITHUB_TOKEN/);
    expect(report).toContain("hermitcrab undo");
  });

  it("test_r19_nothing_written_no_report", async () => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n" });
    await press(PORT, dir, ["y"]);
    for (const command of [PORT, "push", PULL]) expect((await press(command, dir, [])).said).not.toContain("Report");
    expect((await press(`${PORT} --dry-run`, await home({ ".claude/rules/a.md": "A.\n" }), [])).said).not.toContain("Report");
  });
});
