// R1 to R6: memory keeps its words, its project and its order.
import * as fc from "fast-check";
import { mkdir, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fitter } from "../../src/cli/fit.ts";
import type { Job } from "../../src/cli/push.ts";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { BLOCK_LIMIT } from "../../src/connectors/codex/about.ts";
import { findMisfits } from "../../src/connectors/codex/misfits.ts";
import type { Contents, Fact } from "../../src/core/types.ts";
import { machine, PORT } from "../claude-code-to-codex/cli.ts";
import { fill, home } from "../claude-code-to-codex/homes.ts";
import { press } from "../self-check/press.ts";
import { account, quick, quickCodex, slug, typed, withProjects } from "./setup.ts";

const read = (dir: string, path: string) => readFile(join(dir, path), "utf8").catch(() => "");
const projects = (dir: string) => read(dir, ".agents/skills/about-me/projects.md");
const block = async (dir: string) => /<!-- hermitcrab:about:start -->[\s\S]*<!-- hermitcrab:about:end [0-9a-f]+ -->/.exec(await read(dir, ".codex/AGENTS.md"))?.[0] ?? "";
const everything = async (dir: string) => (await Promise.all([".codex/AGENTS.md", ...["SKILL", "facts", "preferences", "projects"].map((n) => `.agents/skills/about-me/${n}.md`)].map((p) => read(dir, p)))).join("\n");
const port = async (dir: string) => press(`${PORT} --yes --no-ai`, dir, [], { env: quick(dir) });
const NOTE = "A world model steers Claude Sonnet 4.5 by naming pitfalls.";

const fact = (text: string, id: string): Fact => ({ id, text, kind: "note", scope: "all", home: "personal", status: "active", sources: [{ ai: "claude-code", ref: `projects/x/memory/a.md#${id}`, date: "2026-12-28" }], approved: "2026-12-28", updated: "2026-12-28", replaces: [] });
const contents = (more: Partial<Contents>): Contents => ({ setup: new Map(), keys: [], facts: [], clashes: [], version: { general: [], personal: [] }, ...more });
const MODELS = [{ name: "gpt-6-sol", about: "For everyday work" }, { name: "gpt-6-luna", about: "Fast and affordable" }];
const fixed = (line: string) => findMisfits(contents({ setup: new Map([["rules/a.md", { bytes: new TextEncoder().encode(`${line}\n`), executable: false }]]) }), MODELS, false)[0]?.fixes[0]?.to;

describe("R1: memory is a record", () => {
  it("test_r1_memory_arrives_word_for_word_and_instructions_still_get_a_fix", async () => {
    const dir = await withProjects({ app: { "papers.md": typed("reference", `- ${NOTE}\n`), "way.md": typed("feedback", "- Read pages through Sonnet subagents, as CLAUDE.md says.\n"), "me.md": typed("user", "- Wrote ~/.claude/CLAUDE.md with Opus 5.\n") } }, { ".claude/CLAUDE.md": "Search with a Sonnet subagent.\n" });
    const got = await port(dir);
    const text = await everything(dir);
    for (const line of [NOTE, "Read pages through Sonnet subagents, as CLAUDE.md says.", "Wrote ~/.claude/CLAUDE.md with Opus 5."]) expect(text).toContain(line);
    expect(text).toContain("Search with a `gpt-6-luna` subagent.");
    expect(got.said).toMatch(/Changed for Codex: +1 line\b/);
  });

  it("test_r1_the_line_is_listed_and_a_fix_can_still_be_picked", async () => {
    const dir = await withProjects({ app: { "papers.md": typed("reference", `- ${NOTE}\n`) } });
    const list = (await press(`${PORT} --dry-run`, dir, [], { env: quick(dir) })).said;
    const number = /^ *(\d+) +memory +-> leave it as it is$/m.exec(list)?.[1] ?? "none";
    expect(list).toContain(NOTE);
    expect(number).toMatch(/^\d+$/);
    await press(`${PORT} --no-ai`, dir, [number, "1", "y"], { env: quick(dir) });
    expect(await projects(dir)).toContain("A world model steers `gpt-6-luna` by naming pitfalls.");
  });

  it("test_r1_property_suggested_answers_never_change_memory", async () => {
    const dir = await home(quickCodex);
    const job = { home: dir, machine: machine(dir), env: quick(dir), now: "2026-12-28T10:00:00Z" } as Job;
    const part = fc.constantFrom("use Sonnet", "Claude Opus 5.6", "`model: haiku`", "WebSearch", "CLAUDE.md", "~/.claude/CLAUDE.md", "ExitPlanMode", "run `/memory`", "a plain word", "\n- and", "\"sonnet\"");
    const fit = fitter(job);
    await fc.assert(fc.asyncProperty(fc.array(fc.array(part, { minLength: 1, maxLength: 6 }).map((parts) => parts.join(" ")), { minLength: 1, maxLength: 5 }), async (texts) => {
      const stored = contents({ facts: texts.map((text, n) => fact(text, String(n))) });
      expect((await fit.fit(stored, new Map())).given.facts.map((f) => f.text)).toEqual(texts);
    }), { seed: 28, numRuns: 100 });
  });
});

describe("R2: a model's name in quotes or code", () => {
  it("test_r2_takes_the_bare_name_there_and_backticks_elsewhere", () => {
    const wanted = {
      'Web searches run on Sonnet (`model: "sonnet"`).': 'Web searches run on `gpt-6-luna` (`model: "gpt-6-luna"`).',
      "Always set `model: sonnet` for helpers.": "Always set `model: gpt-6-luna` for helpers.",
      'Start helpers with the model "sonnet" only.': 'Start helpers with the model "gpt-6-luna" only.',
      "Start helpers with model 'sonnet' only.": "Start helpers with model 'gpt-6-luna' only.",
      'Say "use Sonnet for this" to the helper.': 'Say "use gpt-6-luna for this" to the helper.',
      "Use Sonnet for searches.": "Use `gpt-6-luna` for searches.",
      "It's Sam's rule: use Sonnet for the team's searches.": "It's Sam's rule: use `gpt-6-luna` for the team's searches.",
    };
    expect(Object.fromEntries(Object.keys(wanted).map((line) => [line, fixed(line)]))).toEqual(wanted);
  });

  it("test_r2_property_code_spans_keep_their_backticks", async () => {
    const plain = fc.constantFrom("use Sonnet for tests", "ask a Sonnet agent", "keep it short", "it's fine");
    const code = fc.constantFrom("model: sonnet", 'model: "sonnet"', "run --model=x", "claude-sonnet-5-6", "a sonnet agent");
    const swap = (text: string, to: string) => text.replace(/claude-sonnet-5-6|sonnet/gi, to);
    await fc.assert(fc.property(fc.array(fc.tuple(plain, code), { minLength: 1, maxLength: 4 }), (parts) => {
      const line = parts.map(([p, c]) => `${p}, \`${c}\``).join(" and ");
      fc.pre(/sonnet/i.test(line));
      expect(fixed(line)).toBe(parts.map(([p, c]) => `${swap(p, "`gpt-6-luna`")}, \`${swap(c, "gpt-6-luna")}\``).join(" and "));
    }), { seed: 28, numRuns: 200 });
  });
});

describe("R3 and R4: where memory counts", () => {
  const scopes = async (dir: string) => Object.fromEntries((await collectMemory(dir, "2026-12-28")).found.map((f) => [f.text, f.scope]));

  it("test_r3_feedback_stays_with_its_project_and_facts_about_the_user_count_everywhere", async () => {
    const dir = await withProjects({ app: { "a.md": typed("feedback", "- Run at most 10 helpers.\n"), "b.md": typed("user", "- Works on compilers.\n"), "c.md": typed("project", "- Ships in May.\n") } });
    await fill(dir, { "app/x": "", [`.claude/projects/${slug(dir)}/memory/h.md`]: typed("feedback", "- Never push without asking.\n") });
    expect(await scopes(dir)).toEqual({ "Run at most 10 helpers.": "project:app", "Works on compilers.": "all", "Ships in May.": "project:app", "Never push without asking.": "all" });
    await port(dir);
    expect(await block(dir)).toContain("Never push without asking.");
    expect(await block(dir)).not.toContain("Run at most 10 helpers.");
    expect(await projects(dir)).toMatch(/^## ~\/app\n[\s\S]*- Run at most 10 helpers\./m);
  });

  it("test_r4_a_home_behind_a_link", async () => {
    const real = await home();
    const at = join(await home(), "me");
    await symlink(real, at);
    await fill(real, { [`.claude/projects/${slug(real)}/memory/h.md`]: typed("feedback", "- Said at home.\n"), [`.claude/projects/${slug(real)}-app/memory/a.md`]: typed("project", "- Said in the app.\n"), [`.claude/projects/${slug(at)}-web/memory/a.md`]: typed("project", "- Said in the web.\n") });
    expect(await scopes(at)).toEqual({ "Said at home.": "all", "Said in the app.": "project:app", "Said in the web.": "project:web" });
  });
});

describe("R5: a project's part of about-me", () => {
  it("test_r5_is_headed_by_the_real_folder_and_grouped_by_file_in_order", async () => {
    const outside = join(await home(), "data_sets");
    await mkdir(outside, { recursive: true });
    const dir = await withProjects({
      my_app: {
        "reviews.md": typed("feedback", "The user turned down:\n- many loss terms\n- index networks\n\n**Why:** it is for real use.\n\nSee [[data-rules]].\n"),
        "data-rules.md": typed("project", "- First rule.\n- Second rule.\n"),
      },
      [outside]: { "MEMORY.md": "- Kept in the index.\n" },
      gone: { "old.md": typed("project", "- From a folder that is gone.\n") },
    });
    await mkdir(join(dir, "my_app"));
    await port(dir);
    const text = await projects(dir);
    expect(text).toMatch(/^## ~\/my_app\n\n### data-rules\n\n- First rule\.\n- Second rule\.\n\n### reviews\n\n- The user turned down:\n {2}- many loss terms\n {2}- index networks\n(?: *\n)?(?:- | {2})\*\*Why:\*\* it is for real use\.\n- See \[\[data-rules\]\]\.$/m);
    expect(text).toMatch(new RegExp(`^## ${outside}\\n\\n(?:### MEMORY\\n\\n)?- Kept in the index\\.$`, "m"));
    expect(text).toMatch(/^## gone\n\n### old\n\n- From a folder that is gone\.$/m);
  });

  it("test_r5_two_folders_that_look_alike_keep_the_plain_name", async () => {
    const dir = await withProjects({ "my-app": { "a.md": typed("project", "- Ships in May.\n") }, web: { "a.md": typed("project", "- Ships in June.\n") } });
    await fill(dir, { "my-app/x": "", "my_app/x": "", "web/x": "", ".claude.json": account(["my-app", "my_app", "web"].map((name) => join(dir, name))) });
    await port(dir);
    expect((await projects(dir)).match(/^## .*$/gm)).toEqual(["## my-app", "## ~/web"]);
  });

  it("test_r5_a_second_port_changes_nothing", async () => {
    const dir = await withProjects({ app: { "a.md": typed("feedback", "- Run at most 10 helpers.\n"), "b.md": typed("project", "- Ships in May.\n") } }, { "app/x": "" });
    await port(dir);
    expect(await projects(dir)).toContain("## ~/app\n\n### a\n");
    expect((await port(dir)).said).toMatch(/nothing has changed, so nothing is written/);
  });
});

describe("R6: the block names the folders", () => {
  it("test_r6_says_to_open_about_me_first_when_working_there", async () => {
    const dir = await withProjects({ app: { "a.md": typed("feedback", "- Run at most 10 helpers.\n") }, web: { "a.md": typed("project", "- Ships in May.\n") } }, { "app/x": "", "web/x": "" });
    await port(dir);
    const line = (await block(dir)).split("\n").find((l) => l.includes("~/app")) ?? "";
    expect(line).toContain("~/web");
    expect(line).toMatch(/\bopen\b.*`about-me`.*\bfirst\b/i);
  });

  it("test_r6_without_facts_of_a_project_nothing_is_said", async () => {
    const dir = await withProjects({ app: { "a.md": typed("user", "- Works on compilers.\n") }, web: { "a.md": typed("feedback", "- Be kind.\n") } }, { "app/x": "", "web/x": "" });
    await port(dir);
    expect(await block(dir)).toContain("~/web");
    expect(await block(dir)).not.toContain("~/app");
  });

  it("test_r6_many_folders_stay_within_the_limit_and_the_rest_is_counted", async () => {
    const names = Array.from({ length: 120 }, (_, i) => `${"long-name-".repeat(3)}${String(i).padStart(3, "0")}`);
    const dir = await withProjects({ ...Object.fromEntries(names.map((name) => [name, { "a.md": typed("project", `- Fact of ${name}.\n`) }])), app: { "me.md": typed("user", Array.from({ length: 60 }, (_, i) => `- Prefers thing number ${i} over all the others that were tried.\n`).join("")) } });
    await fill(dir, Object.fromEntries(names.map((name) => [`${name}/x`, ""])));
    await port(dir);
    const text = await block(dir);
    expect(new TextEncoder().encode(text).length).toBeLessThanOrEqual(BLOCK_LIMIT);
    const named = names.filter((name) => text.includes(`~/${name}`)).length;
    expect(named).toBeGreaterThan(5);
    expect(text).toMatch(new RegExp(`\\b${120 - named} more\\b`));
    expect(text).toContain("Prefers thing number 0 ");
  });
});
