// self-check R1 to R5: after a sync, the real Codex is asked what it loaded.
import { chmod, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codexHome, fill, KEY, ordinary, snapshot, type Tree } from "../helpers/homes.ts";
import { PORT, PULL, withMemory } from "../helpers/cli.ts";
import { PATH, press } from "../helpers/press.ts";

const env = { PATH, GITHUB_TOKEN: KEY };
const servers = (list: Record<string, unknown>): Tree => ({ ".claude.json": JSON.stringify({ mcpServers: list }) });
const gh = { gh: { command: "node", env: { GITHUB_TOKEN: "${GITHUB_TOKEN}" } } };
const full = () => withMemory({ ...ordinary, ...codexHome, ...servers(gh), ".claude/rules/more.md": "Explain first.\n" }, "Prefers tabs", "Has a dog");
/** A home that was ported, for one more look at it. */
const ported = async (tree: Tree = {}) => {
  const dir = await full();
  await press(PORT, dir, ["y"], { env });
  await fill(dir, tree);
  return dir;
};

describe("self-check, R1: what Codex loaded", () => {
  it("test_r1_a_full_port_reports_every_item_as_loaded", async () => {
    const got = await press(PORT, await full(), ["y"], { env });
    expect(got.said).toContain("Codex loaded 3 rules, 2 skills, 1 server and 2 facts.");
    expect(got.code).toBe(0);
    expect(got.said).not.toContain(KEY);
  });

  it("test_r1_a_pull_checks_too_and_a_second_run_says_nothing", async () => {
    const dir = await full();
    await press("push", dir, ["y"], { env });
    expect((await press(PULL, dir, ["y"], { env })).said).toMatch(/Codex loaded/);
    expect((await press(PULL, dir, [], { env })).said).not.toMatch(/Codex loaded/);
  });

  it("test_r1_a_file_that_hides_the_instructions_is_named", async () => {
    const dir = await withMemory({ ...ordinary, ".codex/AGENTS.override.md": "Only this.\n" }, "Prefers tabs");
    const got = await press(PORT, dir, ["y"], { env });
    expect(got.code).toBe(2);
    const report = got.said.slice(got.said.lastIndexOf("Report"));
    expect(report).toMatch(/Needs you:[\s\S]*AGENTS\.override\.md/);
    expect(report).toMatch(/Codex loaded .*skills/);
    expect(report).not.toMatch(/loaded.*rule/);
  });

  it("test_r1_a_skill_that_was_removed_is_named", async () => {
    const dir = await ported();
    await rm(join(dir, ".agents/skills/review"), { recursive: true });
    const got = await press("check", dir, [], { env });
    expect(got).toMatchObject({ code: 2 });
    expect(got.said).toMatch(/skill review.*isn't there/);
  });

  it("test_r1_a_missing_part_of_the_instructions_is_named", async () => {
    const dir = await ported();
    await writeFile(join(dir, ".codex/AGENTS.md"), "# My own notes\n");
    const got = await press("check", dir, [], { env });
    expect(got.code).toBe(2);
    expect(got.said).toMatch(/AGENTS\.md.*isn't there/);
  });

  it("test_r1_each_item_stands_once", async () => {
    const dir = await ported({ ".codex/AGENTS.override.md": "Only this.\n" });
    const got = await press("check", dir, [], { env });
    expect(got.said.match(/AGENTS\.override\.md/g)).toHaveLength(1);
  });
});

describe("self-check, R2: servers", () => {
  it.each([
    ["a_missing_program", { gh: { command: "no-such-program" } }, /gh.*no-such-program.*isn't on this computer/],
    ["a_missing_variable", { gh: { command: "node", env: { OTHER_TOKEN: "${OTHER_TOKEN}" } } }, /OTHER_TOKEN/],
  ])("test_r2_%s_is_named", async (_, list, says) => {
    const got = await press(PORT, await withMemory(servers(list), "Prefers tabs"), ["y"], { env });
    expect(got.code).toBe(2);
    expect(got.said.slice(got.said.lastIndexOf("Report"))).toMatch(says);
  });

  it("test_r2_a_server_that_was_switched_off_is_named", async () => {
    const dir = await ported();
    const path = join(dir, ".codex/config.toml");
    await writeFile(path, (await readFile(path, "utf8")).replace("[mcp_servers.gh]\n", "[mcp_servers.gh]\nenabled = false\n"));
    const got = await press("check", dir, [], { env });
    expect(got.code).toBe(2);
    expect(got.said).toMatch(/gh.*switched off/);
  });

  it("test_r2_no_server_is_ever_started", async () => {
    const dir = await withMemory({ "run.sh": { run: "#!/bin/sh\ntouch \"$(dirname \"$0\")/started\"\n" } }, "Prefers tabs");
    await fill(dir, { ...servers({ odd: { command: join(dir, "run.sh") } }), ".codex/config.toml": `[mcp_servers."their.own"]\ncommand = "${join(dir, "run.sh")}"\n` });
    expect((await press(PORT, dir, ["y"], { env })).code).toBe(0);
    expect(Object.keys(await snapshot(dir))).not.toContain("started");
  });
});

describe("self-check, R3: when Codex can't be asked", () => {
  const without = async (run?: string) => {
    const dir = await withMemory({ ".claude/rules/a.md": "A.\n", ...(run && { "bin/codex": { run } }) }, "Prefers tabs");
    return { dir, got: await press(PORT, dir, ["y"], { env: { ...env, PATH: `${dir}/bin:/usr/bin:/bin` } }) };
  };

  it("test_r3_codex_is_not_installed", async () => {
    const { dir, got } = await without();
    expect(got.code).toBe(0);
    expect(got.said).toMatch(/Not checked: +Codex isn't installed/);
    expect(got.said).not.toMatch(/Codex loaded/);
    expect(await readFile(join(dir, ".codex/AGENTS.md"), "utf8")).toContain("A.");
  });

  it("test_r3_codex_fails", async () => {
    const { dir, got } = await without("#!/bin/sh\necho oops >&2\nexit 1\n");
    expect(got.code).toBe(2);
    expect(got.said).toMatch(/Codex stopped with an error/);
    expect(got.said).not.toMatch(/Codex loaded/);
    expect(await readFile(join(dir, ".codex/AGENTS.md"), "utf8")).toContain("A.");
  });

  it("test_r3_codex_gives_something_else", async () => {
    expect((await without("#!/bin/sh\necho '{\"hello\":1}'\n")).got.said).not.toMatch(/Codex loaded/);
  });

  it("test_r3_broken_settings_are_named", async () => {
    const dir = await ported();
    await writeFile(join(dir, ".codex/config.toml"), "broken = [\n");
    const got = await press("check", dir, [], { env });
    expect(got.code).toBe(2);
    expect(got.said).toMatch(/config\.toml/);
  });
});

describe("self-check, R4 and R5", () => {
  it("test_r4_check_works_at_any_time_and_writes_nothing_of_its_own", async () => {
    const dir = await ported();
    const own = async () => Object.entries(await snapshot(dir)).filter(([path]) => !/^\.codex\/(?!AGENTS|config|agents)/.test(path)); // Codex keeps its own records
    const before = await own();
    const got = await press("check", dir, [], { env, interactive: false });
    expect(got.code).toBe(0);
    expect(got.said).toContain("Codex loaded 3 rules, 2 skills, 1 server and 2 facts.");
    expect(await own()).toEqual(before);
  });

  it("test_r4_check_before_any_pull_says_so", async () => {
    const got = await press("check", await withMemory(ordinary, "Prefers tabs"), [], { env });
    expect(got.code).toBe(2);
    expect(got.said).toMatch(/nothing.*Codex.*yet/i);
  });

  it("test_r5_a_subagent_is_written_but_not_seen", async () => {
    const got = await press(PORT, await full(), ["y"], { env });
    expect(got.said).toMatch(/subagent tester: Written, but Codex doesn't show whether it loaded/);
  });

  it("test_r1_an_unreadable_skill_is_not_counted", async () => {
    const dir = await ported();
    await chmod(join(dir, ".agents/skills/review/SKILL.md"), 0o600);
    await writeFile(join(dir, ".agents/skills/review/SKILL.md"), "no header at all\n");
    const got = await press("check", dir, [], { env });
    expect(got.said).toMatch(/skill review/);
    expect(got.code).toBe(2);
  });
});
