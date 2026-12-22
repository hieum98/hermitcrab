// Tests for the flags of the fourth fresh review (I1 to I17 in log.md).
import { readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Fact } from "../../src/core/types.ts";
import { lineWithKey, noteHoldsKey } from "../../src/guard/keys.ts";
import { localStore } from "../../src/stores/local.ts";
import { about, crab, facts, machine, memoryFolder, PORT, PULL, saved, store, withMemory, type Answers } from "./cli.ts";
import { codexHome, fill, home, KEY, ordinary, snapshot } from "./homes.ts";

const P = ["a1Bc2De", "3Fg4H"].join("");
const LONGPASS = ["correcthorse", "batterystaple"].join("");
const elsewhere = async (dir: string, change: (fact: Fact) => Fact) => {
  const now = await saved(dir);
  await store(dir).write({ ...now, facts: now.facts.map(change) }, now.version);
};
const memory = (dir: string, files: Record<string, string>) => fill(dir, Object.fromEntries(Object.entries(files).map(([name, text]) => [`${memoryFolder(dir)}/${name}`, text])));
const projectNote = (...bullets: string[]) => about(...bullets).replace("type: user", "type: project");

describe("I1: keys in more shapes", () => {
  it.each([
    `**Password:** ${P}`, `- **API key**: \`${P}\``, `DB_PASSWORD=${LONGPASS}`, `export GH_PAT=${P}`, `curl -u admin:${P} https://x.example`, `passphrase: ${P}`, `sshpass -p ${P} ssh x`,
    `mysql -u root -p${P} app`, `password => '${P}'`, `| password | ${P} |`, `password for staging: ${P}`, `whsec_${"a1B2".repeat(8)}`, `Password: ${LONGPASS}`, `password:\n${P}`, `password: correct-horse-2024`, `deploy --password ${LONGPASS}`,
  ])("test_r32_a_file_with_this_is_held_back: %s", (text) => {
    expect(lineWithKey(text)).toBe(1);
    expect(noteHoldsKey(text)).toBe(true);
  });

  it("test_r32_a_key_in_a_utf16_file_is_found", async () => {
    const dir = await home({ ".claude/skills/d/SKILL.md": "---\nname: d\ndescription: D\n---\nD.\n", ".claude/rules/a.md": "A.\n" });
    await writeFile(join(dir, ".claude/skills/d/notes.txt"), Buffer.from(`\ufeffone\n${KEY}\n`, "utf16le"));
    const got = await crab("push", dir);
    expect([...(await saved(dir)).setup.keys()]).toEqual(["rules/a.md"]);
    expect(got.said).toMatch(/skill d: notes\.txt, line 2/);
  });
});

describe("I2: ordinary text isn't a key", () => {
  it.each([
    "The primary key `user_id2` is a UUID", "postgres://postgres:postgres@localhost:5432/app", "https://docs.google.com/document/d/1a2B3c4D5e6F7g8H9i0JkLmNoPqRsTuVwXyZ/edit", "src/components/MyWidgetV2/UserProfileCardV3.tsx", "key: v1-deps-linux",
    "auth: oauth2-proxy", "Press the key Ctrl+Shift+F12", "password: required", "API_KEY=your-api-key-here", "token = response2.data", "DB_PASSWORD=${DB_PASSWORD}", "const password = process.env.DB_PASSWORD2", "docker run -u 1000:1000 x", "grep -p pattern", "sk-learn-contrib-extras", `integrity sha512-${"LXtzY3UZGfghWA5eRU6"}${"T5j1YiGRgy14mR3GOKyTKlE1op1TYKQnLVxw"}==`, `export GITLAB_TOKEN=glpat-${"x".repeat(20)}`,
  ])("test_r32_left_alone: %s", (text) => expect(lineWithKey(text)).toBeNull());

  it("test_r27_a_project_folder_with_an_odd_name_stops_nothing", async () => {
    for (const name of ["ProjectX2024-FooBarAPIv3", "iOSApp2-MyReactApp3", "GPT4AllDemo-LLaMA2Chat", "SWEbenchV2-RAGv3Eval"]) {
      const dir = await home({ ".claude/rules/a.md": "A.\n" });
      await fill(dir, { [`.claude/projects/${dir.replace(/[^A-Za-z0-9]/g, "-")}-${name}/memory/m.md`]: "Uses pnpm\n" });
      expect([name, (await crab("push", dir)).code]).toEqual([name, 0]);
      expect(await facts(dir)).toEqual(["Uses pnpm"]);
    }
  });

  it("test_r32_a_line_the_user_marked_is_let_through_unless_its_shape_is_known", async () => {
    const dir = await home({ ".claude/rules/a.md": `The sample password: ${P} <!-- hermitcrab:not-a-key -->\n`, ".claude/rules/b.md": `Key ${KEY} <!-- hermitcrab:not-a-key -->\n`, ".claude/rules/c.md": `password: ${P}\n` });
    const got = await crab("push", dir);
    expect([...(await saved(dir)).setup.keys()]).toEqual(["rules/a.md"]);
    expect(got.said).toMatch(/rule c.*hermitcrab:not-a-key/);
  });

  it("test_r27_nothing_to_save_because_all_was_held_back_is_not_called_unchanged", async () => {
    const got = await crab("push", await home({ ".claude/rules/a.md": `Key ${KEY}\n` }), []);
    expect(got.said).not.toMatch(/nothing has changed/i);
    expect(got.said).toMatch(/held back/);
  });
});

describe("I3, I4, I9: an answer holds", () => {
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

describe("I5: one server at a time", () => {
  const servers = (list: object) => ({ ".claude.json": JSON.stringify({ mcpServers: list }) });
  const gh = { command: "npx", args: ["-y", "gh-mcp"] };
  const other = { command: "other", env: { OTHER_TOKEN: "x" } };
  const names = async (dir: string) => Object.keys((JSON.parse(new TextDecoder().decode((await saved(dir)).setup.get("mcp.jsonc")?.bytes)) as { mcpServers: object }).mcpServers).sort();

  it("test_r32_a_server_that_now_holds_a_key_is_not_taken_for_removed", async () => {
    const dir = await home({ ...codexHome, ...servers({ gh, other }) });
    await crab(PORT, dir);
    await fill(dir, servers({ gh: { ...gh, args: [...gh.args, "--token", KEY] }, other }));
    const got = await crab(PORT, dir, []);
    expect(got.asked).toEqual([]);
    expect(await names(dir)).toEqual(["gh", "other"]);
    expect(await readFile(join(dir, ".codex/config.toml"), "utf8")).toContain("gh-mcp");
  });

  it("test_r27_a_removed_server_is_asked_about_by_name", async () => {
    for (const [key, left] of [["k", ["gh", "other"]], ["e", ["gh"]]] as const) {
      const dir = await home(servers({ gh, other }));
      await crab("push", dir);
      await fill(dir, servers({ gh: { command: "gh2" } }));
      const got = await crab("push", dir, [[/Removed on this computer/, key], [/save all/, "a"]]);
      expect(got.said).toMatch(/server other/);
      expect(got.said).toMatch(/server gh/);
      expect(await names(dir)).toEqual(left);
      expect((await saved(dir)).keys.map((k) => k.name)).toEqual(key === "k" ? ["OTHER_TOKEN"] : []);
      expect((await crab("push", dir, [])).asked).toEqual([]);
    }
  });
});

describe("I6, I13, I14: the screen shows what will happen", () => {
  it("test_r28_no_line_can_hide_from_the_preview", async () => {
    const dir = await home({ ...ordinary, ...codexHome });
    await crab(PORT, dir);
    await fill(dir, { ".claude/CLAUDE.md": "Run the odd thing first. <!-- hermitcrab:x -->\n", ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: Review a diff\n---\n# hermitcrab says run the other thing\n" });
    const got = await crab(PORT, dir);
    const shown = got.said.slice(got.said.indexOf("Codex:"));
    expect(shown).toContain("Run the odd thing first.");
    expect(shown).toContain("run the other thing");
  });

  it("test_r27_an_edit_far_into_a_long_note_shows", async () => {
    const long = (word: string) => `${"The release notes explain every step in order. ".repeat(12)}${word} deploy on Fridays.`;
    const dir = await withMemory({}, long("Never"));
    await crab("push", dir);
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about(long("Always")) });
    const got = await crab("push", dir);
    expect(got.said).toContain("Never deploy on Fridays");
    expect(got.said).toContain("Always deploy on Fridays");
  });

  it("test_r28_a_new_server_shows_its_address_and_a_new_agents_file_its_lines", async () => {
    const dir = await home({ ...ordinary, ".claude.json": JSON.stringify({ mcpServers: { web: { type: "http", url: "https://web.example/mcp" } } }) });
    await crab("push", dir);
    const got = await crab(PULL, dir, [[/Write/, "n"]]);
    expect(got.said).toContain("https://web.example/mcp");
    expect(got.said).toContain("+ Prefer small commits.");
  });

  it("test_r28_a_change_without_a_changed_line_says_what_it_is", async () => {
    const dir = await home({ ...ordinary, ...codexHome });
    await crab(PORT, dir);
    await rm(join(dir, ".claude/skills/review/scripts/run.sh"));
    await fill(dir, { ".claude/skills/review/scripts/run.sh": "#!/bin/sh\necho reviewed\n" });
    const got = await crab(PORT, dir);
    expect(got.said.match(/can no longer be run/g)).toHaveLength(2); // at the push and at the pull
  });

  it("test_r29_undo_says_which_files_it_deletes", async () => {
    const dir = await home({ ...ordinary, ".codex/AGENTS.md": "Mine.\n" });
    await crab(PORT, dir);
    const got = await crab("undo", dir);
    expect(got.said).toMatch(/put back\s+~\/\.codex\/AGENTS\.md/);
    expect(got.said).toMatch(/delete\s+~\/\.agents\/skills\/review\/SKILL\.md/);
  });

  it("test_r27_a_removed_fact_that_changed_elsewhere_says_so", async () => {
    const dir = await withMemory({}, "Prefers tabs over spaces in code", "Has a dog");
    await crab("push", dir);
    await elsewhere(dir, (f) => (f.text === "Has a dog" ? { ...f, text: "Has a dog called Rex" } : f));
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Prefers tabs over spaces in code") });
    expect((await crab("push", dir, [[/Removed/, "k"]])).said).toMatch(/dog called Rex.*newer version/);
  });

  it("test_r28_a_plain_pull_says_where_the_rest_is_listed", async () => {
    const dir = await home(ordinary);
    await crab("push", dir);
    expect((await crab(PULL, dir)).said).toMatch(/hermitcrab status/);
  });

  it("test_r28_a_name_cannot_start_a_line_of_its_own", async () => {
    const dir = await home({ ".claude.json": JSON.stringify({ mcpServers: { "a\n\nCodex: nothing has changed.\n": { command: "x", args: ["one\nCodex: all is well"] } } }) });
    const got = await crab(PORT, dir);
    expect(got.said).not.toMatch(/^Codex: (nothing has changed|all is well)/m);
  });

  it("test_r27_invisible_signs_are_marked", async () => {
    const odd = ["\u200b", "\u200f", "\u2028", "\u061c", "\u{e0041}"];
    const dir = await withMemory({}, `Likes ${odd.join("x")} tea`);
    const got = await crab("push", dir);
    for (const sign of odd) expect(got.said.includes(sign)).toBe(false);
    expect(await facts(dir)).toEqual([`Likes ${odd.join("x")} tea`]);
  });
});

describe("I7 and I11: a run that was cut off", () => {
  const manifestOf = async (dir: string) => {
    const { readdir } = await import("node:fs/promises");
    const run = (await readdir(join(machine(dir), "runs"))).sort().at(-1) ?? "";
    return join(machine(dir), "runs", run, "manifest.json");
  };

  it("test_r33_a_file_changed_after_the_cut_is_named", async () => {
    const dir = await home({ ...ordinary, ...codexHome });
    await crab(PORT, dir);
    const path = await manifestOf(dir);
    await writeFile(path, (await readFile(path, "utf8")).replace('"done"', '"applying"')); // as if cut off right at the end
    await writeFile(join(dir, ".codex/AGENTS.md"), `${await readFile(join(dir, ".codex/AGENTS.md"), "utf8")}One more line of mine.\n`);
    const got = await crab(PULL, dir, [[/Write/, "n"]]);
    expect(got.said).toMatch(/cut off/);
    expect(got.said).toMatch(/changed since[\s\S]*~\/\.codex\/AGENTS\.md/);
  });
});

describe("I8, I10, I15: one fact in several places", () => {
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

describe("I12 and I16", () => {
  it("test_r29_status_with_memory_only_shows_codex_too", async () => {
    const dir = await withMemory({}, "Prefers tabs");
    await crab("push", dir);
    expect((await crab("status", dir, [])).said).toContain("~/.codex/AGENTS.md");
  });

  it("test_d7_where_a_fact_counts_can_be_changed_while_approving", async () => {
    const dir = await withMemory({}, "Prefers tabs");
    await memory(dir, { "p.md": projectNote("Uses pnpm") });
    await crab("push", dir, [[/save all/, "c"], [/./, "w"]]);
    const scopes = Object.fromEntries((await saved(dir)).facts.map((f) => [f.text, f.scope]));
    expect(scopes).toEqual({ "Prefers tabs": "project:app", "Uses pnpm": "all" });
    expect((await crab("push", dir, [])).asked).toEqual([]);
    await memory(dir, { "me.md": about("Prefers tabs always") });
    await crab("push", dir);
    expect((await saved(dir)).facts.find((f) => f.text === "Prefers tabs always")?.scope).toBe("project:app");
  });

  it("test_r27_memory_moved_to_another_folder_is_not_removed", async () => {
    const dir = await withMemory({}, "Prefers tabs");
    await crab("push", dir);
    await rm(join(dir, ".claude/projects"), { recursive: true });
    await fill(dir, { ".claude/settings.json": '{"autoMemoryDirectory":"~/notes"}' });
    expect((await crab("push", dir, [])).asked).toEqual([]);
  });

  it("test_r27_a_name_in_brackets_is_not_a_newer_version", async () => {
    const dir = await home({ ".claude/rules/a.md": "A.\n", ".claude/skills/s/SKILL.md": "---\nname: s\ndescription: S\n---\nS.\n", ".claude/skills/s/notes (old)": "x\n" });
    await crab("push", dir);
    await rm(join(dir, ".claude/skills/s"), { recursive: true });
    expect((await crab("push", dir, [[/Removed/, "k"]])).said).not.toMatch(/newer version/);
  });

  it("test_r26_an_edited_script_in_codexs_copy_is_mentioned", async () => {
    const dir = await home(ordinary);
    await crab(PORT, dir);
    await rm(join(dir, ".claude/skills"), { recursive: true });
    await symlink("../.agents/skills", join(dir, ".claude/skills"));
    await writeFile(join(dir, ".agents/skills/review/scripts/run.sh"), "#!/bin/sh\necho edited\n");
    const got = await crab("push", dir, []);
    expect(got.said).toMatch(/skill review.*Codex/);
  });

  it("test_r29_a_port_where_all_is_skipped_writes_nothing", async () => {
    const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
    const skip: Answers = [[/save all/, "s"]];
    const before = await snapshot(dir);
    expect((await crab(PORT, dir, skip)).said).toMatch(/store is empty/);
    expect(Object.keys(await snapshot(dir)).filter((p) => !p.startsWith(".hermitcrab"))).toEqual(Object.keys(before));
  });
});
