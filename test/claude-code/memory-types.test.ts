// The type of a memory file, however it's written.
import { describe, expect, it } from "vitest";
import { collectMemory } from "../../src/connectors/claude-code/memory.ts";
import { withProjects } from "../helpers/projects.ts";

describe("real-setup, R3: the type, however it's written", () => {
  it.each([["nested", (type: string) => `metadata:\n  type: ${type}\n`], ["at the top", (type: string) => `type: ${type}\n`]])("test_r3_a_colon_in_the_description_keeps_the_type_%s", async (_name, head) => {
    const text = (type: string, line: string) => `---\nname: x\ndescription: Sam said: do it\n${head(type)}---\n- ${line}\n`;
    const dir = await withProjects({ app: { "a.md": text("feedback", "Do it."), "b.md": text("user", "Prefers tea.") } });
    expect((await collectMemory(dir, "2026-12-28")).found.map(({ text, kind, scope }) => [text, kind, scope])).toEqual([["Do it.", "instruction", "project:app"], ["Prefers tea.", "preference", "all"]]);
  });
});
