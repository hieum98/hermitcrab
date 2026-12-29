// A bullet, the reasons below it, and lines that move.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { PORT, saved } from "../helpers/cli.ts";
import { fill } from "../helpers/homes.ts";
import { press } from "../helpers/press.ts";
import { quick, slug, typed, withProjects } from "../helpers/projects.ts";

const read = (dir: string, path: string) => readFile(join(dir, path), "utf8").catch(() => "");
const port = (dir: string) => press(`${PORT} --yes --no-ai`, dir, [], { env: quick(dir) });

describe("real-setup, R5: a bullet and the bold paragraph after it", () => {
  const found = async (type: string, body: string, atHome = false) => {
    const dir = await withProjects(atHome ? {} : { app: { "a.md": typed(type, body) } });
    if (atHome) await fill(dir, { [`.claude/projects/${slug(dir)}/memory/a.md`]: typed(type, body) });
    return (await collectMemory(dir, "2026-12-28")).found.map(({ text, kind }) => [text, kind]);
  };

  it("test_r5_only_a_label_with_a_colon_belongs_to_the_bullet_above", async () => {
    expect((await found("user", "- Prefers tea.\n\n**Use tabs** in Makefiles.\n\n**Never push** to main.\n")).map(([text]) => text)).toEqual(["Prefers tea.", "**Use tabs** in Makefiles.\n\n**Never push** to main."]);
    expect((await found("feedback", "- Rule.\n\n**Why:** a.\n\n**How to apply**: b.\n")).map(([text]) => text)).toEqual(["Rule.\n\n**Why:** a.\n\n**How to apply**: b."]);
  });

  it("test_r5_a_long_reason_doesn_t_make_a_short_rule_a_note", async () => {
    const long = "word ".repeat(120).trim();
    expect(await found("feedback", `- Never push without asking.\n\n**Why:** ${long}\n`, true)).toEqual([[`Never push without asking.\n\n**Why:** ${long}`, "instruction"]]);
    expect((await found("feedback", `- ${long}\n\n**Why:** short.\n`, true)).map(([, kind]) => kind)).toEqual(["note"]);
  });

  it("test_r5_a_line_that_left_and_came_back_in_another_file", async () => {
    const dir = await withProjects({ app: { "a.md": typed("project", "- One.\n- Two.\n"), "b.md": typed("project", "- Three.\n") } }, { "app/x": "" });
    const at = (file: string) => `.claude/projects/${slug(join(dir, "app"))}/memory/${file}`;
    await port(dir);
    await fill(dir, { [at("a.md")]: typed("project", "- One.\n") });
    await port(dir);
    await fill(dir, { [at("b.md")]: typed("project", "- Three.\n- Two.\n") });
    await port(dir);
    expect(await read(dir, ".agents/skills/about-me/projects.md")).toMatch(/### a\n\n- One\.\n\n### b\n\n- Three\.\n- Two\.\n/);
    expect((await port(dir)).said).toMatch(/nothing has changed, so nothing is written/);
  });

  it("test_r5_a_fact_from_two_projects_keeps_its_first_place", async () => {
    const dir = await withProjects({ app: { "a.md": typed("user", "- Likes tea.\n") }, web: { "b.md": typed("user", "- Likes tea.\n- Likes rain.\n") } }, { "app/x": "", "web/x": "" });
    await port(dir);
    const refs = async () => (await saved(dir)).facts.find(({ text }) => text === "Likes tea.")?.sources.map(({ ref }) => ref.split("/memory/")[1]);
    const before = await refs();
    expect(before?.[0]).toBe("a.md#0");
    await fill(dir, { [`.claude/projects/${slug(join(dir, "app"))}/memory/a.md`]: typed("user", "- Likes snow.\n- Likes tea.\n") });
    await port(dir);
    expect(await refs()).toEqual(["a.md#1", ...(before ?? []).slice(1)]);
  });
});
