// What the fresh reviewer of this feature found, each as a test.
import { readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { findMisfits } from "../../src/connectors/codex/misfits.ts";
import { runProgram } from "../../src/bridge/program.ts";
import { Stopped, terminal } from "../../src/cli/terminal.ts";
import { applyFixes } from "../../src/core/fixes.ts";
import { fill, home, snapshot } from "../claude-code-to-codex/homes.ts";
import { about, memoryFolder, PORT, saved, withMemory } from "../claude-code-to-codex/cli.ts";
import { PATH, press } from "./press.ts";
import { signedIn } from "./stand-in.ts";

const env = { PATH };
const agents = (dir: string) => readFile(join(dir, ".codex/AGENTS.md"), "utf8");
const SEARCH = "- Search with a Sonnet subagent.";
const rule = (text: string) => ({ ".claude/rules/a.md": `${text}\n` });

describe("a real terminal", () => {
  const start = () => {
    const input = new PassThrough();
    const said: string[] = [];
    const output = { write: (text: string) => void said.push(text), isTTY: true };
    return { input, said, real: terminal(Object.assign(input, { isTTY: true }) as unknown as NodeJS.ReadStream, output as unknown as NodeJS.WriteStream) };
  };
  const soon = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));

  it("test_r16_a_paste_of_several_lines_comes_in_whole", async () => {
    const { input, real } = start();
    const got = real.write("Paste it.");
    await soon();
    input.write("one\ntwo\n\nthree\n");
    await soon(400);
    input.write("\n");
    expect(await got).toBe("one\ntwo\n\nthree");
  });

  it("test_r16_an_end_line_ends_it_and_the_rest_answers_nothing", async () => {
    const { input, real } = start();
    const got = real.write("Paste it.", "THE END");
    await soon();
    input.write("one\n\ntwo\nTHE END\ny\n");
    expect(await got).toBe("one\n\ntwo");
    const asked = real.ask("Sure?", [{ key: "y", label: "yes" }, { key: "n", label: "no" }]);
    await soon();
    input.write("\n");
    expect(await asked).toBe("n");
  });

  it("test_r16_the_end_of_the_input_stops", async () => {
    const { input, real } = start();
    const got = real.write("Paste it.");
    await soon();
    input.end();
    await expect(got).rejects.toBeInstanceOf(Stopped);
  });
});

describe("answers that count", () => {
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

describe("Claude Code's own files", () => {
  it.each(["both link to one file", "Claude's links to Codex's"])("test_r10_claude_md_stays_when_%s", async (how) => {
    const dir = await home({ "dots/AI.md": `${SEARCH}\n`, ".claude/rules/b.md": "Be kind.\n", ".codex/.keep": "" });
    if (how.startsWith("both")) {
      await symlink("../dots/AI.md", join(dir, ".claude/CLAUDE.md"));
      await symlink("../dots/AI.md", join(dir, ".codex/AGENTS.md"));
    } else {
      await writeFile(join(dir, ".codex/AGENTS.md"), `${SEARCH}\n`);
      await symlink("../.codex/AGENTS.md", join(dir, ".claude/CLAUDE.md"));
    }
    const before = await readFile(join(dir, ".claude/CLAUDE.md"), "utf8");
    await press(`${PORT} --yes`, dir, [], { env });
    expect(await readFile(join(dir, ".claude/CLAUDE.md"), "utf8")).toBe(before);
  });

  it("test_r10_a_skills_folder_shared_by_both_stays", async () => {
    const dir = await home({ "dots/skills/s/SKILL.md": "---\nname: s\ndescription: d\nallowed-tools: Read\n---\nUse haiku for small lookups.\n", ".claude/.keep": "", ".agents/.keep": "" });
    await symlink("../dots/skills", join(dir, ".claude/skills"));
    await symlink("../dots/skills", join(dir, ".agents/skills"));
    const before = await snapshot(join(dir, "dots"));
    await press(`${PORT} --yes`, dir, [], { env });
    expect(await snapshot(join(dir, "dots"))).toEqual(before);
  });

  it("test_r10_a_fix_touches_only_its_line", () => {
    const line = "Use haiku for small lookups.";
    const bytes = (text: string, code = "utf8" as BufferEncoding) => new Uint8Array(Buffer.from(text, code));
    const setup = new Map([["skills/a/SKILL.md", { bytes: bytes(`${line}\r\n\`\`\`\r\n${line}\r\n\`\`\`\r\nend\r\n`), executable: false }], ["skills/b/SKILL.md", { bytes: bytes(`${line}\ncaf\xe9\n`, "latin1"), executable: false }]]);
    const fixes = [...setup.keys()].map((place) => ({ ai: "codex" as const, place, line, to: "Use x.", updated: "2026-12-22" }));
    const got = applyFixes({ setup, facts: [], fixes }, "codex").setup;
    expect(Buffer.from(got.get("skills/a/SKILL.md")?.bytes ?? []).toString()).toBe(`Use x.\r\n\`\`\`\r\n${line}\r\n\`\`\`\r\nend\r\n`);
    expect(got.get("skills/b/SKILL.md")?.bytes).toEqual(setup.get("skills/b/SKILL.md")?.bytes);
  });
});

describe("what Codex really has", () => {
  const broken = async (dir: string, body: string) => {
    await fill(dir, { "bin/codex": { run: `#!/bin/sh\n${body}\nexec "${new URL("../../node_modules/.bin/codex", import.meta.url).pathname}" "$@"\n` } });
    return { PATH: `${dir}/bin:${PATH}` };
  };

  it("test_r2_without_the_list_of_servers_none_is_started", async () => {
    const dir = await home({ ...rule("- Be kind."), "run.sh": { run: "#!/bin/sh\ntouch \"$HOME/started\"\n" } });
    await fill(dir, { ".codex/config.toml": `[mcp_servers.x]\ncommand = "${dir}/run.sh"\n` });
    const got = await press(PORT, dir, ["y"], { env: await broken(dir, '[ "$1" = mcp ] && exit 1') });
    expect(got.said).toContain("Not checked");
    expect(Object.keys(await snapshot(dir))).not.toContain("started");
  });

  it("test_r3_a_program_that_hangs_is_stopped_with_its_children", async () => {
    const dir = await home({ "slow.sh": { run: "#!/bin/sh\nsleep 20\necho late\n" } });
    const before = Date.now();
    expect(await runProgram(join(dir, "slow.sh"), [], { cwd: dir, env: { PATH: "/usr/bin:/bin" }, seconds: 1 })).toBeNull();
    expect(Date.now() - before).toBeLessThan(5000);
  });

  it("test_r1_counts_what_codex_has_and_not_the_store", async () => {
    const dir = await withMemory(rule("- Be kind."), "Prefers tabs");
    await press(PORT, dir, ["y"], { env });
    await fill(dir, { ".claude/rules/b.md": "- Be brief.\n", [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs", "Has a dog") });
    await press("push", dir, ["y"], { env });
    const got = await press("check", dir, [], { env });
    expect(got.said).toMatch(/Codex loaded 1 rule and 1 fact\./);
    expect(got.said).toMatch(/hermitcrab pull --to codex/);
    expect(got.code).toBe(2);
  });

  it("test_r1_an_edit_in_hermitcrabs_part_shows", async () => {
    const dir = await home({ ...rule("- Be kind."), ".claude/rules/b.md": "- Be brief.\n" });
    await press(PORT, dir, ["y"], { env });
    await writeFile(join(dir, ".codex/AGENTS.md"), (await agents(dir)).replace("- Be brief.\n", ""));
    const got = await press("check", dir, [], { env });
    expect(got.said).toMatch(/Codex loaded 1 rule\./);
    expect(got.said).toMatch(/edited/);
    expect(got.code).toBe(2);
  });

  it("test_r1_a_facts_file_that_is_gone_shows", async () => {
    const dir = await withMemory({}, "Has a dog", "Has a cat");
    await press(PORT, dir, ["y"], { env });
    await rm(join(dir, ".agents/skills/about-me/facts.md"));
    const got = await press("check", dir, [], { env });
    expect(got.said).not.toMatch(/2 facts/);
    expect(got.code).toBe(2);
  });

  it("test_r2_a_server_that_is_gone_shows", async () => {
    const dir = await home({ ...rule("- Be kind."), ".claude.json": JSON.stringify({ mcpServers: { gh: { command: "node" } } }) });
    await press(PORT, dir, ["y"], { env });
    await writeFile(join(dir, ".codex/config.toml"), "");
    const got = await press("check", dir, [], { env });
    expect(got.said).toMatch(/config\.toml/);
    expect(got.code).toBe(2);
  });

  it("test_r1_no_false_alarms", async () => {
    const dir = await withMemory({ ".claude/CLAUDE.md": "", ".claude/skills/m/SKILL.md": "---\nname: 'db: migrate'\ndescription: d\n---\nx\n", ".claude/commands/about-media.md": "Do it.\n" }, "Prefers tabs");
    const got = await press(PORT, dir, ["y"], { env });
    expect(got.said).toMatch(/Codex loaded 2 skills and 1 fact\./);
    expect(got.code).toBe(0);
    const only = await press(PORT, await home({ ".claude/agents/r.md": "---\nname: r\ndescription: d\n---\nReview.\n" }), ["y"], { env });
    expect(only.said).not.toMatch(/none of what/);
  });

  it("test_r19_no_change_is_claimed_that_was_not_made", async () => {
    const dir = await home(rule("- Be kind."));
    await press(PORT, dir, ["y"], { env });
    await writeFile(join(dir, ".codex/AGENTS.md"), (await agents(dir)).replace("Be kind", "Be mean"));
    await fill(dir, { ".claude/rules/b.md": `${SEARCH}\n` });
    const got = await press(PORT, dir, ["y"], { env });
    expect(got.said).not.toMatch(/Changed for Codex/);
  });

  it("test_r4_two_versions_in_the_store_are_named_by_check", async () => {
    const dir = await home(rule("- One."));
    const { crab } = await import("../claude-code-to-codex/cli.ts");
    const { localStore } = await import("../../src/stores/local.ts");
    await press(PORT, dir, ["y"], { env });
    const store = localStore(join(dir, ".hermitcrab-machine/store"));
    const now = await store.read();
    const as = (text: string) => ({ ...now, setup: new Map([...now.setup].map(([path, entry]) => [path, { ...entry, bytes: new TextEncoder().encode(new TextDecoder().decode(entry.bytes).replace("One", text)) }])) });
    await store.write(as("Two"), now.version);
    await store.write(as("Three"), now.version);
    expect((await store.read()).clashes).toHaveLength(1);
    const got = await crab("check", dir, [], { env });
    expect(got.said).toMatch(/Two computers/);
    expect(got.code).toBe(2);
  });
});

describe("lines that don't fit", () => {
  const MODELS = ["gpt-6.3-astra", "gpt-6-sol", "gpt-6-luna"].map((name) => ({ name, about: "" }));
  const find = (text: string, more: Record<string, string> = {}, under?: string) => findMisfits({
    setup: new Map(Object.entries({ "rules/a.md": text, ...more }).map(([path, value]) => [path, { bytes: new TextEncoder().encode(value), executable: false }])),
    facts: under ? [{ id: "f", text: "reading", under, kind: "preference", scope: "all", home: "personal", status: "active", sources: [{ ai: "x", ref: "x", date: "" }], approved: null, updated: "", replaces: [] }] : [],
  }, MODELS, false);

  it.each([
    "Use claude-3-5-sonnet-20241022 for search.", "Use Claude 3.5 Sonnet for search.", "Use claude-3-opus for plans.", "Sonnet handles the reading.", "Start a Sonnet-powered helper.",
    "Read /home/ada/.claude/CLAUDE.md first.", "Read /Users/ada/.claude/CLAUDE.md first.",
  ])("test_r6_found: %s", (line) => {
    const [got] = find(line);
    expect(got?.line).toBe(line);
    expect(got?.fixes[0]?.to).not.toMatch(/sonnet|opus|\.claude/i);
  });

  it.each(["Convert audio to Opus at 96 kbps.", "Keep CLAUDE.md and AGENTS.md in sync.", "Number the movements: opus 27 comes first.", "Haiku has three lines and 17 syllables."])("test_r6_not_found: %s", (line) => expect(find(line)).toEqual([]));

  it("test_r6_other_places", () => {
    expect(find("x", { "commands/fix.md": "---\ndescription: d\n---\nGo.\n", "rules/b.md": "See ~/.claude/commands/fix.md for that." })[0]?.fixes[0]?.to).toBe("See ~/.agents/skills/fix for that.");
    expect(find("x", { "skills/s/SKILL.md": "---\nname: s\ndescription: Searches with a Sonnet subagent\n---\nGo.\n" })).toHaveLength(1);
    expect(find("x", {}, "Use Sonnet subagents for")).toHaveLength(1);
  });

  it("test_r6_a_fence_inside_a_fence", () => {
    expect(find("````md\n```js\nx\n```\n````\nUse haiku for small lookups.\n").map((m) => m.line)).toEqual(["Use haiku for small lookups."]);
    expect(find("```\n~~~\nUse haiku for x.\n```\nUse haiku for small lookups.\n").map((m) => m.line)).toEqual(["Use haiku for small lookups."]);
  });

  it("test_r8_a_fix_with_a_model_codex_lacks_is_dropped", async () => {
    const line = "- Post it to the team board.";
    const dir = await home(rule(line));
    const { env } = await signedIn(dir, () => ({ findings: [{ line, why: "No board.", fixes: ["- Ask Opus 5.6 to post it.", "- Use gemini-3-pro to post it.", "- Use GPT 99 Dream for it.", "- Say \u202eit."] }] }));
    const got = await press(PORT, dir, ["y", "n"], { env });
    expect(got.asked[1]?.question).toBeDefined();
    expect(got.said).not.toMatch(/Opus 5\.6|gemini|GPT 99|Say/);
  });

  it("test_r10_a_change_in_a_long_line_is_shown", async () => {
    const got = await press(`${PORT} --dry-run`, await home(rule(`- ${"word ".repeat(120)}and search with a Sonnet subagent.`)), [], { env });
    expect(got.said).toMatch(/- .*Sonnet subagent/);
    expect(got.said).toMatch(/\+ .*gpt-6-luna` subagent/);
  });
});
