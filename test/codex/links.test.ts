// real-setup R7 to R13: each project's instructions reach Codex through a link.
import { execFile } from "node:child_process";
import { chmod, cp, readFile, readlink, rm, stat, symlink } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, onTestFinished } from "vitest";
import { applyPlan } from "../../src/apply/apply.ts";
import type { Change } from "../../src/core/types.ts";
import { machine, PORT, PULL } from "../helpers/cli.ts";
import { fill, home, KEY, snapshot, type Tree } from "../helpers/homes.ts";
import { PATH, press } from "../helpers/press.ts";
import { account, quick, quickCodex, typed, withProjects } from "../helpers/projects.ts";

const link = (path: string) => readlink(path).catch(() => null);
/** A home where Claude Code knows these folders. Those that start with a slash stand elsewhere. */
async function withCode(folders: Record<string, Tree>, tree: Tree = { ".claude/CLAUDE.md": "Be brief.\n" }): Promise<string> {
  const dir = await home({ ...quickCodex, ...tree });
  const full = (folder: string) => (folder.startsWith("/") ? folder : join(dir, folder));
  for (const [folder, files] of Object.entries(folders)) await fill(full(folder), { "code.txt": "x\n", ...files });
  await fill(dir, { ".claude.json": account(Object.keys(folders).map(full)) });
  return dir;
}
const go = (dir: string, command = PORT, keys = ["y"]) => press(`${command}${/check|undo|push/.test(command) ? "" : " --no-ai"}`, dir, keys, { env: quick(dir) });
const dry = async (dir: string, command = PORT) => (await go(dir, `${command} --dry-run`, [])).said;
/** The number in the list of the line that names this path. */
const number = async (dir: string, path: string) => new RegExp(`^ *(\\d+) +${path.replaceAll(".", "\\.")}`, "m").exec(await dry(dir))?.[1] ?? "none";
const OWN = { "CLAUDE.md": "PROJECT-TEXT\n" };
const script = new URL("../helpers/patched.ts", import.meta.url).pathname;
async function patched(dir: string, how: string, at: number, command: string, watched: string[] = []): Promise<{ code: number; writes: number; said: string } | "SIGKILL"> {
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [script, dir, machine(dir), how, String(at), command, JSON.stringify(quick(dir)), ...watched], { env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: dir } });
    return JSON.parse(stdout) as { code: number; writes: number; said: string };
  } catch (error) {
    if ((error as { signal?: string }).signal === "SIGKILL") return "SIGKILL";
    throw error;
  }
}

describe("real-setup, R7: a link where AGENTS.md is missing", () => {
  it("test_r7_one_yes_makes_it_and_the_real_codex_loads_the_text", async () => {
    const elsewhere = await home();
    const dir = await withCode({ app: OWN, [elsewhere]: { "CLAUDE.md": "ELSEWHERE-TEXT\n" } });
    const before = await dry(dir);
    expect(before).toMatch(/new +~\/app\/AGENTS\.md\n.*link to CLAUDE\.md/);
    expect(before).toContain(`${elsewhere}/AGENTS.md`);
    expect(before).not.toContain(`~/${elsewhere}`);
    expect(await link(join(dir, "app/AGENTS.md"))).toBeNull();
    const got = await press(`${PORT} --no-ai`, dir, ["y"], { env: { PATH } });
    expect(got.asked).toHaveLength(1);
    expect(got.said.slice(got.said.lastIndexOf("Report"))).toMatch(/Projects: +2 /);
    expect([await link(join(dir, "app/AGENTS.md")), await link(join(elsewhere, "AGENTS.md"))]).toEqual(["CLAUDE.md", "CLAUDE.md"]);
    for (const [cwd, text] of [[join(dir, "app"), "PROJECT-TEXT"], [elsewhere, "ELSEWHERE-TEXT"]] as const) {
      const { stdout } = await promisify(execFile)(new URL("../../node_modules/.bin/codex", import.meta.url).pathname, ["debug", "prompt-input", "hello"], { cwd, env: { PATH: process.env.PATH, HOME: dir }, maxBuffer: 1 << 26 });
      expect(stdout).toContain(text);
    }
  });

  it("test_r7_property_every_kind_of_project_keeps_what_it_has", async () => {
    const own: Record<string, Tree> = { none: {}, file: { "CLAUDE.md": "a\n" }, link: { "CLAUDE.md": { link: "docs/a.md" }, "docs/a.md": "a\n" }, broken: { "CLAUDE.md": { link: "nowhere" } }, circle: { "CLAUDE.md": { link: "AGENTS.md" } }, folder: { "CLAUDE.md/x": "a\n" } };
    const inner: Record<string, Tree> = { none: {}, file: { ".claude/CLAUDE.md": "b\n" } };
    const agents: Record<string, Tree> = { none: {}, file: { "AGENTS.md": "c\n" }, broken: { "AGENTS.md": { link: "gone.md" } }, folder: { "AGENTS.md/x": "c\n" } };
    const over: Record<string, Tree> = { none: {}, file: { "AGENTS.override.md": "d\n" } };
    const folders: Record<string, Tree> = {};
    const wanted: Record<string, string> = {};
    for (const [a, x] of Object.entries(own)) for (const [b, y] of Object.entries(inner)) for (const [c, z] of Object.entries(agents)) for (const [d, w] of Object.entries(over)) {
      const name = `p-${a}-${b}-${c}-${d}`;
      folders[name] = { ...x, ...y, ...z, ...w };
      const to = a === "file" || a === "link" ? "CLAUDE.md" : b === "file" ? ".claude/CLAUDE.md" : null;
      if (to && c === "none" && d === "none") wanted[join(name, "AGENTS.md")] = `link ${to}`;
    }
    const dir = await withCode(folders);
    const kept = async () => Object.fromEntries(Object.entries(await snapshot(dir)).filter(([path]) => path.startsWith("p-")));
    const before = await kept();
    await go(dir);
    expect(await kept()).toEqual(Object.fromEntries(Object.entries({ ...before, ...wanted }).sort(([a], [b]) => (a < b ? -1 : 1))));
    expect(Object.keys(wanted)).toHaveLength(8);
    await go(dir, "undo");
    expect(await kept()).toEqual(before);
  });

  it("test_r7_pull_offers_it_too_and_a_home_with_nothing_else_as_well", async () => {
    const dir = await withCode({ app: OWN });
    await go(dir, "push");
    expect(await link(join(dir, "app/AGENTS.md"))).toBeNull();
    await go(dir, PULL);
    expect(await link(join(dir, "app/AGENTS.md"))).toBe("CLAUDE.md");
    const bare = await withCode({ app: OWN }, {});
    await go(bare);
    expect(await link(join(bare, "app/AGENTS.md"))).toBe("CLAUDE.md");
  });

  it("test_r7_one_folder_with_two_names_and_claude_codes_own_folders", async () => {
    const dir = await withCode({ app: OWN, ".claude/worktree": OWN, gone: {} });
    await rm(join(dir, "gone"), { recursive: true });
    await symlink(join(dir, "app"), join(dir, "same"));
    await fill(dir, { "CLAUDE.md": "HOME\n", ".claude.json": account(["same", "app", ".claude/worktree", "gone", ""].map((name) => join(dir, name))) });
    const said = await dry(dir);
    expect(said.match(/^ +new +.*(?<!codex\/)AGENTS\.md$/gm)).toHaveLength(1);
    await go(dir);
    expect([await link(join(dir, "app/AGENTS.md")), await link(join(dir, "AGENTS.md")), await link(join(dir, ".claude/worktree/AGENTS.md"))]).toEqual(["CLAUDE.md", null, null]);
  });
});

describe("real-setup, R8: an AGENTS.md that's there", () => {
  it("test_r8_a_broken_link_is_reported_and_left", async () => {
    const dir = await withCode({ app: { ...OWN, "AGENTS.md": { link: "gone.md" } }, web: { ...OWN, "AGENTS.md": "mine\n" }, api: { ...OWN, "AGENTS.override.md": "mine\n" } });
    const said = await dry(dir);
    expect(said).toMatch(/- ~\/app\/AGENTS\.md: .*leads to nothing/);
    expect(said).not.toMatch(/~\/(web|api)/);
    await go(dir);
    expect(await link(join(dir, "app/AGENTS.md"))).toBe("gone.md");
  });

  it("test_r8_check_names_a_link_whose_file_is_gone", async () => {
    const dir = await withCode({ app: OWN });
    await press(`${PORT} --no-ai`, dir, ["y"], { env: { PATH } });
    const fine = await press("check --no-ai", dir, [], { env: { PATH } });
    expect(fine.code).toBe(0);
    expect(fine.said).toMatch(/- .*~\/app\/AGENTS\.md: Written, but Codex doesn't show/);
    await rm(join(dir, "app/CLAUDE.md"));
    const gone = await press("check --no-ai", dir, [], { env: { PATH } });
    expect(gone.code).toBe(2);
    expect(gone.said).toMatch(/- ~\/app\/AGENTS\.md: .*leads to nothing/);
  });
});

describe("real-setup, R9: nothing else outside the home folder", () => {
  it("test_r9_only_this_link", async () => {
    const [dir, outside] = [await home({ "app/CLAUDE.md": "a\n" }), await home({ "CLAUDE.md": "a\n", "sub/CLAUDE.md": "a\n", "taken/CLAUDE.md": "a\n", "taken/AGENTS.md": "mine\n" })];
    const bytes = (text: string) => new TextEncoder().encode(text);
    const change = (path: string, more: Partial<Change>): Change => ({ path, action: "create", before: null, after: bytes(more.link ?? "x"), executable: false, why: "", runs: [], ...more });
    const apply = (c: Change) => applyPlan({ target: "codex", changes: [c], leftOut: [] }, { home: dir, machine: machine(dir) }).then(() => "written", (e: { code?: string }) => e.code);
    const before = await snapshot(outside);
    for (const bad of [
      change(join(outside, "AGENTS.md"), {}), change("../x/AGENTS.md", {}), change(join(outside, "notes.md"), { link: "CLAUDE.md" }), change(join(outside, "AGENTS.md"), { link: "/etc/passwd" }),
      change(join(outside, "AGENTS.md"), { link: "../CLAUDE.md" }), change(join(outside, "AGENTS.md"), { link: "sub/CLAUDE.md" }), change(join(outside, "AGENTS.md"), { link: ".claude/CLAUDE.md" }), change("app/AGENTS.md", { link: "CLAUDE.md" }), change(join(outside, "nowhere/AGENTS.md"), { link: "CLAUDE.md" }),
    ]) expect([bad.path, bad.link, await apply(bad)]).toEqual([bad.path, bad.link, "unsafe-path"]);
    expect(await apply(change(join(outside, "taken/AGENTS.md"), { link: "CLAUDE.md" }))).toBe("changed");
    expect(await snapshot(outside)).toEqual(before);
    expect(await apply(change(join(outside, "AGENTS.md"), { link: "CLAUDE.md" }))).toBe("written");
    expect(await link(join(outside, "AGENTS.md"))).toBe("CLAUDE.md");
  });
});

describe("real-setup, R10: undo, and a run that's cut off", () => {
  it("test_r10_undo_removes_the_links_and_leaves_what_stands_there_by_now", async () => {
    const dir = await withCode({ app: OWN, web: OWN, api: { ...OWN, "own.md": "mine\n" } });
    const before = await snapshot(join(dir, "app"));
    await go(dir);
    for (const name of ["web", "api"]) {
      expect(await link(join(dir, name, "AGENTS.md"))).toBe("CLAUDE.md");
      await rm(join(dir, name, "AGENTS.md"));
    }
    await fill(dir, { "web/AGENTS.md": "CLAUDE.md", "api/AGENTS.md": { link: "own.md" } });
    const got = await go(dir, "undo");
    expect(await snapshot(join(dir, "app"))).toEqual(before);
    expect([await readFile(join(dir, "web/AGENTS.md"), "utf8"), await link(join(dir, "api/AGENTS.md"))]).toEqual(["CLAUDE.md", "own.md"]);
    const left = got.said.slice(got.said.indexOf("left alone"));
    for (const path of ["~/web/AGENTS.md", "~/api/AGENTS.md"]) expect(left).toContain(path);
    expect(await dry(dir)).toMatch(/new +~\/app\/AGENTS\.md/);
  });

  it("test_r10_cut_off_at_any_write_the_next_run_ends_well", async () => {
    const start = await withCode({ app: OWN });
    const [copies, wrong]: [string[], string[]] = [[], []];
    const copy = async () => {
      const [dir, outside] = [await home(), await home(OWN)];
      await cp(start, dir, { recursive: true });
      await fill(dir, { ".claude.json": account([join(dir, "app"), outside]) });
      copies.push(dir);
      return { dir, outside };
    };
    const state = async ({ dir, outside }: { dir: string; outside: string }) => [await link(join(dir, "app/AGENTS.md")), await link(join(outside, "AGENTS.md")), Object.keys(await snapshot(dir)).filter((path) => !path.startsWith(".hermitcrab-machine")), Object.keys(await snapshot(outside))];
    for (const command of [PORT, "undo"]) {
      const ready = async () => {
        const at = await copy();
        if (command === "undo") await go(at.dir);
        return at;
      };
      const whole = await ready();
      const done = await patched(whole.dir, "cut", -1, command, [whole.outside]);
      if (done === "SIGKILL") throw new Error("it was to run to its end");
      const wanted = await state(whole);
      expect(wanted[0]).toBe(command === "undo" ? null : "CLAUDE.md");
      expect(done.writes).toBeGreaterThan(5);
      const queue = Array.from({ length: done.writes }, (_, i) => i);
      await Promise.all(Array.from({ length: 3 }, async () => {
        for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
          const one = await ready();
          if ((await patched(one.dir, "cut", at, command, [one.outside])) !== "SIGKILL") wrong.push(`${command} ${at}: it wasn't cut off`);
          const next = await patched(one.dir, "cut", -1, command, [one.outside]);
          if (next === "SIGKILL" || JSON.stringify(await state(one)) !== JSON.stringify(wanted)) wrong.push(`${command} ${at}: ${JSON.stringify(await state(one))}`);
        }
      }));
    }
    expect(wrong).toEqual([]);
  }, 300_000);
});

describe("real-setup, R11: asked once", () => {
  it("test_r11_nothing_new_no_question", async () => {
    const dir = await withCode({ app: OWN });
    await go(dir);
    expect(await link(join(dir, "app/AGENTS.md"))).toBe("CLAUDE.md");
    const again = await go(dir, PORT, []);
    expect(again.asked).toEqual([]);
    expect(again.said).not.toContain("~/app");
  });

  it("test_r11_turned_down_or_deleted_comes_back_only_with_again", async () => {
    const dir = await withCode({ app: OWN, web: OWN, api: OWN });
    await go(dir, PORT, [await number(dir, "~/app/AGENTS.md"), "l", await number(dir, "~/api/AGENTS.md"), "s", "y"]);
    expect([await link(join(dir, "app/AGENTS.md")), await link(join(dir, "api/AGENTS.md")), await link(join(dir, "web/AGENTS.md"))]).toEqual([null, null, "CLAUDE.md"]);
    await rm(join(dir, "web/AGENTS.md"));
    const next = await dry(dir);
    expect(next).toContain("~/api/AGENTS.md");
    expect(next).not.toMatch(/~\/(app|web)\/AGENTS\.md/);
    expect((await go(dir, "check --no-ai --dry-run", [])).said).not.toMatch(/new +~\/\w+\/AGENTS/);
    const back = (await go(dir, "check --again --no-ai --dry-run", [])).said;
    for (const name of ["app", "web"]) expect(back).toContain(`~/${name}/AGENTS.md`);
    await go(dir, "check --again --no-ai");
    expect([await link(join(dir, "app/AGENTS.md")), await link(join(dir, "web/AGENTS.md"))]).toEqual(["CLAUDE.md", "CLAUDE.md"]);
  });

  it("test_r11_saving_without_writing_makes_no_link", async () => {
    const dir = await withCode({ app: OWN, web: OWN });
    await go(dir, PORT, [await number(dir, "~/web/AGENTS.md"), "l", "o"]);
    expect(await link(join(dir, "app/AGENTS.md"))).toBeNull();
    const next = await dry(dir);
    expect(next).toContain("~/app/AGENTS.md");
    expect(next).not.toContain("~/web/AGENTS.md");
  });
});

describe("real-setup, R12: what Codex can't do with it", () => {
  it("test_r12_a_long_file_and_one_that_pulls_in_others", async () => {
    const dir = await withCode({ long: { "CLAUDE.md": "0123456789abcde\n".repeat(2100) }, pulls: { "CLAUDE.md": "Rules:\n@docs/more.md\n", "docs/more.md": "x\n" }, fits: { "CLAUDE.md": "0123456789abcde\n".repeat(2048) } });
    const said = await dry(dir);
    expect(said).toMatch(/- ~\/long\/CLAUDE\.md: .*33 KB.*32 KB/);
    expect(said).toMatch(/- ~\/pulls\/CLAUDE\.md: .*@docs\/more\.md/);
    expect(said).not.toMatch(/- ~\/fits/);
    await go(dir);
    for (const name of ["long", "pulls", "fits"]) expect(await link(join(dir, name, "AGENTS.md"))).toBe("CLAUDE.md");
  });

  it("test_r12_a_folder_that_can_not_be_written", async () => {
    const dir = await withCode({ closed: OWN, open: OWN });
    await chmod(join(dir, "closed"), 0o555);
    onTestFinished(() => chmod(join(dir, "closed"), 0o755));
    const said = await dry(dir);
    expect(said).toMatch(/- ~\/closed\/AGENTS\.md: .*can't be written/);
    await go(dir);
    expect([await link(join(dir, "closed/AGENTS.md")), await link(join(dir, "open/AGENTS.md"))]).toEqual([null, "CLAUDE.md"]);
  });

  it("test_r12_a_disk_without_links_goes_on_with_the_rest", async () => {
    const dir = await withCode({ app: OWN });
    const got = await patched(dir, "no-links", 0, `${PORT} --no-ai`);
    expect(got).not.toBe("SIGKILL");
    const said = got === "SIGKILL" ? "" : got.said;
    expect(said.slice(said.lastIndexOf("Report"))).toMatch(/~\/app\/AGENTS\.md.*link/);
    expect((await stat(join(dir, ".codex/AGENTS.md"))).isFile()).toBe(true);
    expect(await link(join(dir, "app/AGENTS.md"))).toBeNull();
    await go(dir, "undo");
    expect(await readFile(join(dir, ".codex/AGENTS.md"), "utf8").catch(() => "gone")).toBe("gone");
  });
});

describe("real-setup, R13: what's read from ~/.claude.json", () => {
  it("test_r13_only_servers_and_folder_names_and_no_folder_name_in_the_store", async () => {
    const dir = await withProjects({ "secret-plan": { "a.md": typed("project", "- Ships in May.\n") } }, { "secret-plan/CLAUDE.md": "x\n" });
    const odd = `key-${KEY}`;
    await fill(dir, { [`${odd}/CLAUDE.md`]: "x\n", "two\nlines/CLAUDE.md": "x\n", ".claude.json": account(["secret-plan", odd, "two\nlines"].map((name) => join(dir, name)), { userID: "PLANTED-ID" }) });
    const { said } = await go(dir);
    const files = await snapshot(dir);
    const texts = await Promise.all(Object.keys(files).filter((path) => /^\.(codex|agents|hermitcrab-machine)\//.test(path)).map(async (path) => [path, await readFile(join(dir, path), "utf8")] as const));
    const all = `${said}\n${texts.map(([path, text]) => `${path}\n${text}`).join("\n")}`;
    for (const planted of ["planted@example.com", "PLANTED-HISTORY", "PLANTED-ID", KEY, "two\nlines"]) expect(all).not.toContain(planted);
    expect(await link(join(dir, "secret-plan/AGENTS.md"))).toBe("CLAUDE.md");
    expect(texts.find(([path]) => path.endsWith("about-me/projects.md"))?.[1]).toContain("## ~/secret-plan");
    expect(texts.filter(([path, text]) => path.includes("/store/") && text.includes(`${dir}/secret-plan`)).map(([path]) => path)).toEqual([]);
    expect(texts.filter(([path, text]) => path.includes("/store/general/") && text.includes("secret-plan")).map(([path]) => path)).toEqual([]);
  });
});
