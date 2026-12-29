// Links when a project isn't as it was.
import { execFile } from "node:child_process";
import { existsSync, symlinkSync } from "node:fs";
import { chmod, readFile, readlink, rename, rm, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, onTestFinished } from "vitest";
import { applyPlan, undoLast } from "../../src/apply/apply.ts";
import { run } from "../../src/cli/run.ts";
import type { Change } from "../../src/core/types.ts";
import { machine, PORT, PULL } from "../helpers/cli.ts";
import { fill, home, snapshot, type Tree } from "../helpers/homes.ts";
import { PATH, press } from "../helpers/press.ts";
import { account, quick, quickCodex } from "../helpers/projects.ts";

const OWN = { "CLAUDE.md": "PROJECT-TEXT\n" };
const BRIEF: Tree = { ".claude/CLAUDE.md": "Be brief.\n" };
const link = (path: string) => readlink(path).catch(() => null);
const links = (dir: string, ...names: string[]) => Promise.all(names.map((name) => link(join(name.startsWith("/") ? name : join(dir, name), "AGENTS.md"))));
const codexFile = (dir: string) => readFile(join(dir, ".codex/AGENTS.md"), "utf8").catch(() => null);
const list = (dir: string, names: string[]) => fill(dir, { ".claude.json": account(names.map((name) => (name.startsWith("/") ? name : join(dir, name)))) });
async function withCode(folders: Record<string, Tree>, tree: Tree = BRIEF): Promise<string> {
  const dir = await home({ ...quickCodex, ...tree });
  for (const [folder, files] of Object.entries(folders)) await fill(folder.startsWith("/") ? folder : join(dir, folder), { "code.txt": "x\n", ...files });
  await list(dir, Object.keys(folders));
  return dir;
}
/** This made-up Codex can't say what it loaded, so a run that wrote something ends with 2. Only 1 means that it failed. */
const FAILED = 1;
const go = (dir: string, command = PORT, keys = ["y"]) => press(`${command}${/check|undo|push|status/.test(command) ? "" : " --no-ai"}`, dir, keys, { env: quick(dir) });
const dry = async (dir: string) => (await go(dir, `${PORT} --dry-run`, [])).said;
const offers = async (dir: string) => [...(await dry(dir)).matchAll(/^ +new +(\S+\/AGENTS\.md)$/gm)].map(([, path]) => path).filter((path) => path !== "~/.codex/AGENTS.md");
const number = async (dir: string, path: string) => new RegExp(`^ *(\\d+) +${path.replaceAll(".", "\\.")}`, "m").exec(await dry(dir))?.[1] ?? "none";
const report = (said: string) => said.slice(said.lastIndexOf("\nReport"));
const close = async (path: string, mode: number) => {
  await chmod(path, mode);
  onTestFinished(() => chmod(path, 0o755).catch(() => {}));
};
async function failing(dir: string, code: string, command = PORT): Promise<{ code: number; said: string }> {
  const { stdout } = await promisify(execFile)(process.execPath, [new URL("../helpers/failing-link.ts", import.meta.url).pathname, dir, machine(dir), code, `${command} --no-ai`, JSON.stringify(quick(dir))], { env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: dir } });
  return JSON.parse(stdout) as { code: number; said: string };
}
const change = (path: string): Change => ({ path, action: "create", before: null, after: new TextEncoder().encode("CLAUDE.md"), link: "CLAUDE.md", executable: false, why: "", runs: [] });

describe("real-setup, R10: undo when a project isn't as it was", () => {
  it.each([["can't be written", 0o555], ["can't be opened", 0o000]])("test_r10_a_folder_that_%s_is_named_and_the_rest_is_undone", async (_name, mode) => {
    const outside = await home(OWN);
    const dir = await withCode({ app: OWN, [outside]: {} });
    await go(dir);
    expect(await links(dir, "app", outside)).toEqual(["CLAUDE.md", "CLAUDE.md"]);
    await close(outside, mode);
    const got = await go(dir, "undo");
    expect(got.code).toBe(0);
    expect(got.said).toMatch(/Done: 2 files as before/);
    expect(got.said.slice(got.said.indexOf("Done:"))).toMatch(new RegExp(`couldn't be taken back[\\s\\S]*${outside}/AGENTS\\.md`));
    expect([await codexFile(dir), ...(await links(dir, "app"))]).toEqual([null, null]);
    expect((await go(dir, "undo", [])).said).toMatch(/nothing to undo/);
    expect((await go(dir)).code).not.toBe(FAILED);
  });

  it("test_r10_a_folder_that_was_renamed_is_named", async () => {
    const dir = await withCode({ app: OWN });
    await go(dir);
    await rename(join(dir, "app"), join(dir, "moved"));
    const { said } = await go(dir, "undo");
    expect(said.slice(said.indexOf("Done:"))).toMatch(/couldn't be taken back[\s\S]*~\/app\/AGENTS\.md/);
  });

  it("test_r10_a_link_the_user_made_stays", async () => {
    const dir = await withCode({ app: OWN, web: OWN });
    const plan = { target: "codex" as const, changes: ["app", "web"].map((name) => change(join(dir, name, "AGENTS.md"))), leftOut: [] };
    const places = { home: dir, machine: machine(dir) };
    const stopped = await applyPlan(plan, places, { beforeWrite: (n) => void (n === 1 && symlinkSync("CLAUDE.md", join(dir, "web/AGENTS.md"))) }).catch((error: Error) => error.message);
    expect(await links(dir, "app", "web")).toEqual([null, "CLAUDE.md"]);
    expect(stopped).toMatch(/except those someone else changed: ~\/web\/AGENTS\.md/);
    await rm(join(dir, "web/AGENTS.md"));
    await applyPlan(plan, places);
    await rm(join(dir, "web/AGENTS.md"));
    await new Promise((done) => setTimeout(done, 20)); // a disk's clock has steps of a few milliseconds
    await symlink("CLAUDE.md", join(dir, "web/AGENTS.md"));
    expect(await undoLast(places)).toMatchObject({ restored: [join(dir, "app/AGENTS.md")], skipped: [join(dir, "web/AGENTS.md")] });
    expect(await links(dir, "app", "web")).toEqual([null, "CLAUDE.md"]);
  });

  it("test_r11_a_deleted_link_isn_t_offered_after_an_undo_either", async () => {
    const dir = await withCode({ app: OWN, web: OWN });
    await go(dir);
    await rm(join(dir, "app/AGENTS.md"));
    await go(dir, "undo");
    expect(await offers(dir)).toEqual(["~/web/AGENTS.md"]);
    expect((await go(dir, "check --again --no-ai --dry-run", [])).said).toContain("~/app/AGENTS.md");
  });
});

describe("real-setup, R12: one project doesn't stop the others", () => {
  it("test_r12_a_file_that_can_not_be_read", async () => {
    const dir = await withCode({ app: OWN, other: OWN });
    await close(join(dir, "other/CLAUDE.md"), 0o000);
    const got = await go(dir);
    expect(got.code).not.toBe(FAILED);
    expect(got.said).toMatch(/- ~\/other\/CLAUDE\.md: .*can't be read/);
    expect(await links(dir, "app", "other")).toEqual(["CLAUDE.md", null]);
    await chmod(join(dir, "app/CLAUDE.md"), 0o000);
    for (const command of [PORT, "status", "check --again --no-ai"]) expect((await go(dir, command, [])).said).not.toMatch(/went wrong/);
  });

  it("test_r12_a_full_disk_there_goes_on_with_the_rest_and_is_tried_again", async () => {
    for (const code of ["EDQUOT", "EIO"]) {
      const dir = await withCode({ app: OWN });
      const got = await failing(dir, code);
      expect(got.code).toBe(2);
      expect(report(got.said)).toMatch(new RegExp(`~/app/AGENTS\\.md.*${code}.*next run`));
      expect(await codexFile(dir)).toContain("Be brief.");
      expect(await offers(dir)).toEqual(["~/app/AGENTS.md"]);
    }
  });

  it("test_r12_a_disk_without_links_is_asked_about_once", async () => {
    const dir = await withCode({ app: OWN });
    const got = await failing(dir, "EPERM");
    expect(got.code).toBe(2);
    expect(report(got.said)).not.toMatch(/Projects:/);
    expect(await offers(dir)).toEqual([]);
    expect((await go(dir, "check --again --no-ai --dry-run", [])).said).toContain("~/app/AGENTS.md");
  });

  it("test_r10_when_no_link_could_be_made_nothing_is_said_about_undo", async () => {
    const dir = await withCode({});
    await go(dir);
    await fill(dir, { "app/CLAUDE.md": "x\n" });
    await list(dir, ["app"]);
    const got = await failing(dir, "EPERM");
    expect(report(got.said)).toContain("~/app/AGENTS.md");
    expect(got.said).not.toMatch(/hermitcrab undo/);
    expect((await go(dir, "undo --dry-run", [])).said).toContain("~/.codex/AGENTS.md");
  });

  it("test_r12_the_limit_counts_the_folders_above_too", async () => {
    const half = { "CLAUDE.md": "0123456789abcde\n".repeat(1280) };
    const dir = await withCode({ outer: { ...half, ".git/HEAD": "x\n" }, "outer/inner": half, "outer/own": { ...half, ".git/HEAD": "x\n" }, loose: half, "loose/inner": half });
    const said = await dry(dir);
    expect(said).toMatch(/- ~\/outer\/inner\/CLAUDE\.md: .*40 KB.*32 KB/);
    // Without .git anywhere above, Codex reads only the folder itself. The temporary folder may stand in a repository.
    let isInRepo = false;
    for (let at = dir; at !== dirname(at); at = dirname(at)) isInRepo ||= existsSync(join(dirname(at), ".git"));
    expect([...said.matchAll(/^- (\S+): .*32 KB.*$/gm)].map(([, path]) => path)).toEqual(["~/outer/inner/CLAUDE.md", ...(isInRepo ? ["~/loose/inner/CLAUDE.md"] : [])]);
  });
});

describe("real-setup, R7 and R9: which links are offered", () => {
  it("test_r9_settings_folders_that_are_projects_themselves", async () => {
    const dots = await home({ "claude/CLAUDE.md": "Be brief.\n", "codex/CLAUDE.md": "How these settings are laid out.\n" });
    const dir = await withCode({ [join(dots, "claude")]: {}, [join(dots, "codex")]: {} }, {});
    await symlink(join(dots, "claude"), join(dir, ".claude"));
    await symlink(join(dots, "codex"), join(dir, ".codex"));
    expect((await go(dir)).code).not.toBe(FAILED);
    expect(await codexFile(dir)).toContain("Be brief.");
    expect(await links(dir, join(dots, "claude"), join(dots, "codex"))).toEqual([null, null]);
  });

  it("test_r9_a_place_that_codex_own_instructions_lead_to", async () => {
    const dir = await withCode({ dotfiles: OWN, app: OWN }, { ...BRIEF, ".codex/AGENTS.md": { link: "../dotfiles/AGENTS.md" } });
    expect(await offers(dir)).toEqual(["~/app/AGENTS.md"]);
    expect((await go(dir)).code).not.toBe(FAILED);
    expect(await readFile(join(dir, "dotfiles/AGENTS.md"), "utf8")).toContain("Be brief.");
    expect(await readFile(join(dir, "dotfiles/CLAUDE.md"), "utf8")).toBe("PROJECT-TEXT\n");
  });

  it("test_r7_pull_with_an_empty_store", async () => {
    const dir = await withCode({ app: OWN }, {});
    expect((await go(dir, PULL)).code).not.toBe(FAILED);
    expect(await links(dir, "app")).toEqual(["CLAUDE.md"]);
    const got = await go(dir, PULL, []);
    expect([got.code, got.said]).toEqual([2, expect.stringMatching(/store is empty/)]);
  });

  it("test_r7_a_folder_with_a_backtick", async () => {
    const dir = await withCode({ "ti`ck": OWN });
    await go(dir);
    expect(await links(dir, "ti`ck")).toEqual(["CLAUDE.md"]);
  });

  it("test_r7_a_home_behind_a_link_has_one_name", async () => {
    const dir = await withCode({ long: { "CLAUDE.md": "0123456789abcde\n".repeat(2100) } });
    const at = join(await home(), "me");
    await symlink(dir, at);
    const said = [await dry(at), (await go(at)).said, (await go(at, "undo")).said].join("\n");
    for (const file of ["AGENTS", "CLAUDE"]) expect(said).toContain(`~/long/${file}.md`);
    expect(said).not.toContain(dir);
  });

  it("test_r7_a_project_that_changes_between_the_list_and_the_yes", async () => {
    for (const what of ["app/CLAUDE.md", "app"]) {
      const dir = await withCode({ app: OWN });
      const said: string[] = [];
      const terminal = { interactive: true, say: (text: string) => void said.push(text), write: async () => "", ask: async () => (await rm(join(dir, what), { recursive: true }), "y") };
      const code = await run(`${PORT} --no-ai`.split(" "), { home: dir, env: { HERMITCRAB_HOME: machine(dir), ...quick(dir) }, platform: "linux", now: new Date("2026-12-28T10:00:00Z"), terminal });
      expect([code, said.at(-1)]).toEqual([1, expect.stringMatching(/~\/app\/AGENTS\.md changed since the plan was shown/)]);
    }
  });
});

describe("real-setup, R8: links that lead nowhere, or where the user can't look", () => {
  it("test_r8_a_broken_override_and_a_closed_folder", async () => {
    const closed = await home({ "sub/AGENTS.md": "mine\n" });
    const dir = await withCode({ over: { ...OWN, "AGENTS.override.md": { link: "gone.md" } }, far: { ...OWN, "AGENTS.md": { link: join(closed, "sub/AGENTS.md") } } });
    await close(join(closed, "sub"), 0o000);
    const said = await dry(dir);
    expect(said).toMatch(/- ~\/over\/AGENTS\.override\.md: .*leads to nothing/);
    expect(said).toMatch(/- ~\/far\/AGENTS\.md: .*can't be opened/);
    expect(said).not.toMatch(/far\/AGENTS\.md: .*(nothing|Delete)/);
    expect(await offers(dir)).toEqual([]);
  });

  it("test_r8_check_leaves_what_the_user_put_there_or_deleted", async () => {
    const dir = await withCode({ app: { ...OWN, "own.md": "mine\n" }, web: OWN });
    await press(`${PORT} --no-ai`, dir, ["y"], { env: { PATH } });
    await rm(join(dir, "app/AGENTS.md"));
    await symlink("own.md", join(dir, "app/AGENTS.md"));
    await rm(join(dir, "web/AGENTS.md"));
    const got = await press("check --no-ai", dir, [], { env: { PATH } });
    expect(got.code).toBe(0);
    expect(got.said).not.toMatch(/~\/(app|web)/);
  });
});

describe("real-setup, R11: what was turned down", () => {
  it("test_r11_comes_back_with_again_when_nothing_was_ever_written", async () => {
    const dir = await withCode({ app: OWN }, {});
    await go(dir, PORT, ["1", "l", "y"]);
    expect(await offers(dir)).toEqual([]);
    await go(dir, "check --again --no-ai");
    expect(await links(dir, "app")).toEqual(["CLAUDE.md"]);
  });

  it("test_r11_a_no_to_everything_remembers_nothing_and_an_old_no_outlives_later_runs", async () => {
    const dir = await withCode({ app: OWN, web: OWN });
    await go(dir, PORT, [await number(dir, "~/app/AGENTS.md"), "l", "n"]);
    expect(await offers(dir)).toEqual(["~/app/AGENTS.md", "~/web/AGENTS.md"]);
    await go(dir, PORT, [await number(dir, "~/app/AGENTS.md"), "l", "y"]);
    await fill(dir, { ".claude/CLAUDE.md": "Be very brief.\n" });
    await go(dir);
    expect(await links(dir, "app", "web")).toEqual([null, "CLAUDE.md"]);
    expect(await offers(dir)).toEqual([]);
  });

  it("test_r12_a_note_about_a_link_goes_with_it", async () => {
    const dir = await withCode({ long: { "CLAUDE.md": "0123456789abcde\n".repeat(2100) } });
    const got = await go(dir, PORT, [await number(dir, "~/long/AGENTS.md"), "l", "y"]);
    expect(report(got.said)).not.toMatch(/Not moved/);
    expect(Object.keys(await snapshot(join(dir, "long")))).toEqual(["CLAUDE.md", "code.txt"]);
  });
});
