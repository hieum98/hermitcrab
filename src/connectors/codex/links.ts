import { access, constants, lstat, readlink, stat } from "node:fs/promises";
import { join } from "node:path";
import { shownPath } from "../../core/paths.ts";
import type { Change, LeftOut, Written } from "../../core/types.ts";
import { namesPulledIn } from "../claude-code/imports.ts";
import { readProjects } from "../claude-code/projects.ts";
import { encode } from "../files.ts";

// Codex reads a project's AGENTS.md, Claude Code its CLAUDE.md. A link gives one file both names.

/** Where a project's instructions stand, the first one counts. */
export const TARGETS = ["CLAUDE.md", ".claude/CLAUDE.md"];
/** Codex cuts a project's instructions here, without a word. */
const CUTS = 32 * 1024;

const isFile = (path: string) => stat(path).then((info) => info.isFile(), () => false);
const isThere = (path: string) => lstat(path).then(() => true, () => false);

/**
 * The links that projects lack, and what Codex can't do with the files they lead to.
 * One that the user turned down or deleted only comes `again` when asked for.
 */
export async function planLinks(home: string, written: Written, refused: string[], again: boolean): Promise<{ changes: Change[]; leftOut: LeftOut[] }> {
  const { homes, folders, hidden } = await readProjects(home);
  const changes: Change[] = [];
  const leftOut: LeftOut[] = hidden.length > 0 ? [{ item: `${hidden.length} ${hidden.length === 1 ? "project" : "projects"}`, reason: "The folder's name can't be shown: it looks like it holds a key, or has signs that would garble the screen. So Hermitcrab leaves it alone." }] : [];
  const seen = new Set<string>();
  for (const { path: folder, real } of folders) {
    if (seen.has(real)) continue;
    seen.add(real);
    const path = join(real, "AGENTS.md");
    const name = (file: string) => shownPath(join(folder, file), ...homes);
    const here = await Promise.all(TARGETS.map((target) => isFile(join(real, target))));
    const target = TARGETS[here.indexOf(true)];
    if (await isThere(path)) {
      if (!(await stat(path).catch(() => null))) leftOut.push({ item: name("AGENTS.md"), reason: "This link leads to nothing, so Codex gets no instructions for that project. Delete it or mend it." });
      else if (target && (await readlink(path).catch(() => null)) === target) leftOut.push(...(await limitsOf(join(real, target), name(target), home)));
      continue;
    }
    if (!target || (await isThere(join(real, "AGENTS.override.md"))) || (!again && (refused.includes(path) || written[path]))) continue;
    if (!(await access(real, constants.W_OK).then(() => true, () => false))) {
      leftOut.push({ item: name("AGENTS.md"), reason: "This folder can't be written, so Codex gets no instructions for that project." });
      continue;
    }
    leftOut.push(...(await limitsOf(join(real, target), name(target), home)));
    changes.push({ path, action: "create", before: null, after: encode(target), link: target, executable: false, why: `A link to ${target}, so that Codex reads this project's instructions too.`, runs: [] });
  }
  return { changes, leftOut };
}

async function limitsOf(file: string, item: string, home: string): Promise<LeftOut[]> {
  const { size } = await stat(file);
  const names = await namesPulledIn(file, home);
  return [
    ...(size > CUTS ? [{ item, reason: `It has ${Math.ceil(size / 1024)} KB. Codex reads only the first 32 KB of a project's instructions, so it doesn't get the end.` }] : []),
    ...(names.length > 0 ? [{ item, reason: `It pulls in ${names.slice(0, 5).map((name) => `@${name}`).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}. Codex sees only the name there, not the text.` }] : []),
  ];
}
