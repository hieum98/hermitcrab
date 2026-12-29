// Answers about lines that don't fit Codex.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Stopped } from "../../src/cli/terminal.ts";
import { PORT, saved, withMemory } from "../helpers/cli.ts";
import { home } from "../helpers/homes.ts";
import { PATH, press } from "../helpers/press.ts";
import { signedIn } from "../helpers/stand-in.ts";

const env = { PATH };
const agents = (dir: string) => readFile(join(dir, ".codex/AGENTS.md"), "utf8");
const SEARCH = "- Search with a Sonnet subagent.";
const rule = (text: string) => ({ ".claude/rules/a.md": `${text}\n` });

describe("self-check, answers that count", () => {
  it("test_r9_leave_it_on_a_new_fact", async () => {
    const dir = await withMemory({}, "Wants reviews done with Sonnet 5.6");
    const look = await press(`${PORT} --dry-run`, dir, [], { env });
    const n = /^ *(\d+) {2}memory/m.exec(look.said)?.[1] ?? "none";
    await press(PORT, dir, [n, "l", "y"], { env });
    expect(await agents(dir)).toContain("Wants reviews done with Sonnet 5.6");
    expect((await saved(dir)).fixes).toMatchObject([{ to: null }]);
  });

  it("test_r9_own_words_on_a_new_fact", async () => {
    const dir = await withMemory({}, "Wants reviews done with Sonnet 5.6");
    const look = await press(`${PORT} --dry-run`, dir, [], { env });
    const n = /^ *(\d+) {2}memory/m.exec(look.said)?.[1] ?? "none";
    await press(PORT, dir, [n, "t", ":Wants careful reviews", "y"], { env });
    expect(await agents(dir)).toContain("Wants careful reviews");
  });

  it("test_r11_again_keeps_own_words_as_the_suggestion", async () => {
    const dir = await home(rule(SEARCH));
    await press(PORT, dir, ["2", "t", ":Mine.", "y"], { env });
    expect(await agents(dir)).toContain("- Mine.");
    await press("check --again --yes", dir, [], { env });
    expect(await agents(dir)).toContain("- Mine.");
  });

  it("test_r11_the_later_choice_counts_on_the_same_day", async () => {
    const fix = { ai: "codex" as const, place: "rules/a.md", line: SEARCH };
    const { joinFixes } = await import("../../src/stores/local.ts");
    const a = { ...fix, to: "- Use x.", updated: "2026-12-22T10:00:00.000Z" };
    const b = { ...fix, to: null, updated: "2026-12-22T11:00:00.000Z" };
    expect(joinFixes([a], [b])).toEqual([b]);
    expect(joinFixes([b], [a])).toEqual([b]);
    const dir = await home(rule(SEARCH));
    await press(PORT, dir, ["y"], { env });
    expect((await saved(dir)).fixes?.[0]?.updated).toBe("2026-12-22T10:00:00.000Z");
  });

  it("test_r18_yes_without_codex_says_what_waits", async () => {
    const got = await press(`${PORT} --yes`, await home(rule(SEARCH)), [], { env: { PATH: "/usr/bin:/bin" }, interactive: false });
    expect(got.code).toBe(2);
    expect(got.said).toMatch(/Needs you:[\s\S]*fit Codex/);
  });

  it("test_r18_a_line_codex_named_keeps_waiting", async () => {
    const dir = await home(rule("- Post it to the team board."));
    const { env, requests } = await signedIn(dir, () => ({ findings: [{ line: "- Post it to the team board.", why: "No board.", fixes: ["- Write it down."] }] }));
    expect((await press(`${PORT} --yes`, dir, [], { env })).code).toBe(2);
    const again = await press(`${PORT} --yes`, dir, [], { env });
    expect(again.code).toBe(2);
    expect(again.said).toMatch(/hermitcrab check/);
    expect(requests).toHaveLength(1);
    // Asked again, and "ask me next time" means just that.
    await press("check", dir, ["1", "s", "y"], { env });
    expect((await press("check", dir, ["1", "1", "y"], { env })).said).toContain("- Write it down.");
  });

  it("test_r7_the_same_text_is_read_once", async () => {
    const dir = await home(rule("- Be kind."));
    const { env, requests } = await signedIn(dir, () => ({ findings: [] }));
    await press(PORT, dir, ["y"], { env });
    await press("check", dir, [], { env });
    expect(requests).toHaveLength(1);
    await press("check --again", dir, [], { env });
    expect(requests).toHaveLength(2);
  });

  it("test_r19_a_stop_in_the_second_list_says_what_was_written", async () => {
    const dir = await home(rule("- Post it to the team board."));
    const { env } = await signedIn(dir, () => ({ findings: [{ line: "- Post it to the team board.", why: "No board.", fixes: ["- Write it down."] }] }));
    const { run } = await import("../../src/cli/run.ts");
    const said: string[] = [];
    let n = 0;
    const code = await run(PORT.split(" "), { home: dir, env: { ...env, HERMITCRAB_HOME: join(dir, ".hermitcrab-machine") }, platform: "linux", now: new Date(), terminal: { interactive: true, say: (text) => void said.push(text), write: async () => "", ask: async () => {
      if (n++ === 0) return "y";
      throw new Stopped();
    } } });
    expect(code).toBe(2);
    expect(said.at(-1)).toMatch(/hermitcrab undo/);
    expect(said.join("\n")).not.toMatch(/Nothing was saved/);
  });
});
