// More shapes of keys, and ordinary text that isn't one.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lineWithKey, noteHoldsKey } from "../../src/guard/keys.ts";
import { crab, facts, saved } from "../helpers/cli.ts";
import { fill, home, KEY } from "../helpers/homes.ts";

const P = ["a1Bc2De", "3Fg4H"].join("");
const LONGPASS = ["correcthorse", "batterystaple"].join("");

describe("claude-code-to-codex, I1: keys in more shapes", () => {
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

describe("claude-code-to-codex, I2: ordinary text isn't a key", () => {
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
