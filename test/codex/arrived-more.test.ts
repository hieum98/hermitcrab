// What Codex really has, compared with what was written.
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runProgram } from "../../src/bridge/program.ts";
import { about, memoryFolder, PORT, withMemory } from "../helpers/cli.ts";
import { fill, home, snapshot } from "../helpers/homes.ts";
import { PATH, press } from "../helpers/press.ts";

const env = { PATH };
const agents = (dir: string) => readFile(join(dir, ".codex/AGENTS.md"), "utf8");
const SEARCH = "- Search with a Sonnet subagent.";
const rule = (text: string) => ({ ".claude/rules/a.md": `${text}\n` });

describe("self-check, what Codex really has", () => {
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
    const { crab } = await import("../helpers/cli.ts");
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
