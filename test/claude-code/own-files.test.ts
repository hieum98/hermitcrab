// Claude Code's own files stay as they are.
import { readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyFixes } from "../../src/core/fixes.ts";
import { PORT } from "../helpers/cli.ts";
import { home, snapshot } from "../helpers/homes.ts";
import { PATH, press } from "../helpers/press.ts";

const env = { PATH };
const SEARCH = "- Search with a Sonnet subagent.";

describe("self-check, Claude Code's own files", () => {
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
