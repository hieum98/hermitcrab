import { access, constants, lstat, readlink, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { shownPath } from "../../core/paths.ts";
import type { Change, LeftOut, Written } from "../../core/types.ts";
import { namesPulledIn } from "../claude-code/imports.ts";
import { readProjects } from "../claude-code/projects.ts";
import { encode } from "../files.ts";

// Codex reads a project's AGENTS.md, Claude Code its CLAUDE.md. A link gives one file both names.

/** Where a project's instructions stand, the first one counts. */
export const TARGETS = ["CLAUDE.md", ".claude/CLAUDE.md"];
/** Where Codex looks for them, the first one counts. */
const [OVERRIDE, AGENTS] = ["AGENTS.override.md", "AGENTS.md"];
/** Codex cuts a project's instructions here, without a word. */
const CUTS = 32 * 1024;

const isFile = (path: string) => stat(path).then((info) => info.isFile(), () => false);
const isThere = (path: string) => lstat(path).then(() => true, () => false);
const can = (path: string, mode: number) => access(path, mode).then(() => true, () => false);

/** "dead": a link that leads to nothing. "closed": one that leads where the user can't look. */
async function stateOf(path: string): Promise<"none" | "fine" | "dead" | "closed"> {
  if (!(await isThere(path))) return "none";
  return stat(path).then(() => "fine", (error: NodeJS.ErrnoException) => (["ENOENT", "ENOTDIR", "ELOOP"].includes(error.code ?? "") ? "dead" : "closed"));
}

/** The place a path means in the end, also when nothing stands there yet. */
async function endOf(path: string, steps = 0): Promise<string> {
  const target = steps < 20 ? await readlink(path).catch(() => null) : null;
  if (target !== null) return endOf(resolve(dirname(path), target), steps + 1);
  return join(await realpath(dirname(path)).catch(() => dirname(path)), basename(path));
}

export interface Links {
  changes: Change[];
  leftOut: LeftOut[];
  /** What Codex can't do with a project's file, by the path of the link that would bring it there. */
  limits: Map<string, LeftOut[]>;
}

/**
 * The links that projects lack, and what Codex can't do with the files they lead to.
 * One that the user turned down or deleted only comes `again` when asked for.
 */
export async function planLinks(home: string, written: Written, refused: string[], again: boolean): Promise<Links> {
  const { homes, folders, hidden } = await readProjects(home);
  const changes: Change[] = [];
  const leftOut: LeftOut[] = hidden.length > 0 ? [{ item: `${hidden.length} ${hidden.length === 1 ? "project" : "projects"}`, reason: "The folder's name can't be shown: it looks like it holds a key, or has signs that would garble the screen. So Hermitcrab leaves it alone." }] : [];
  /** Files that Codex reads through a link, by the link. */
  const linked = new Map<string, { file: string; item: string; isNew: boolean }>();
  // Codex's own instructions can stand in a project too, when they are a link.
  const own = await endOf(join(home, ".codex", AGENTS));
  const seen = new Set<string>();
  for (const { path: folder, real } of folders) {
    const path = join(real, AGENTS);
    if (seen.has(real) || path === own) continue;
    seen.add(real);
    const name = (file: string) => shownPath(join(folder, file), ...homes);
    const here = await Promise.all(TARGETS.map((target) => isFile(join(real, target))));
    const target = TARGETS[here.indexOf(true)];
    const [agents, override] = [await stateOf(path), await stateOf(join(real, OVERRIDE))];
    if (agents === "dead") leftOut.push({ item: name(AGENTS), reason: "This link leads to nothing, so Codex gets no instructions for that project. Delete it or mend it." });
    if (agents === "closed") leftOut.push({ item: name(AGENTS), reason: "This link leads to a file that can't be opened, so Codex gets no instructions for that project." });
    if (override === "dead") leftOut.push({ item: name(OVERRIDE), reason: "This link leads to nothing, and Hermitcrab makes no AGENTS.md beside it. Delete it or mend it." });
    if (agents !== "none") {
      if (agents === "fine" && target && (await readlink(path).catch(() => null)) === target) linked.set(path, { file: join(real, target), item: name(target), isNew: false });
      continue;
    }
    if (!target || override !== "none" || (!again && (refused.includes(path) || written[path]))) continue;
    if (!(await can(real, constants.W_OK))) {
      leftOut.push({ item: name(AGENTS), reason: "This folder can't be written, so Codex gets no instructions for that project." });
      continue;
    }
    linked.set(path, { file: join(real, target), item: name(target), isNew: true });
    if (await can(join(real, target), constants.R_OK)) changes.push({ path, action: "create", before: null, after: encode(target), link: target, executable: false, why: `A link to ${target}, so that Codex reads this project's instructions too.`, runs: [] });
  }

  const limits = new Map<string, LeftOut[]>();
  for (const [path, { file, item, isNew }] of linked) {
    const found = await limitsOf(file, item, home, await bytesAbove(dirname(path), linked));
    if (isNew && changes.some((change) => change.path === path)) limits.set(path, found);
    else leftOut.push(...found);
  }
  return { changes, leftOut, limits };
}

/** How much Codex reads on its way down to a folder: it starts where .git stands. */
async function bytesAbove(folder: string, linked: Map<string, { file: string }>): Promise<number> {
  let sum = 0;
  for (let at = folder; ; at = dirname(at)) {
    if (at !== folder) {
      const names = [join(at, OVERRIDE), join(at, AGENTS), linked.get(join(at, AGENTS))?.file ?? ""];
      for (const name of names) {
        const info = name ? await stat(name).catch(() => null) : null;
        if (!info?.isFile()) continue;
        sum += info.size;
        break;
      }
    }
    if (await isThere(join(at, ".git"))) return sum;
    if (at === dirname(at)) return 0;
  }
}

async function limitsOf(file: string, item: string, home: string, above: number): Promise<LeftOut[]> {
  const size = await stat(file).then((info) => info.size, () => 0);
  const names = await namesPulledIn(file, home).catch(() => null);
  if (names === null) return [{ item, reason: "It can't be read, so Codex gets no instructions for that project." }];
  const kb = (bytes: number) => `${Math.ceil(bytes / 1024)} KB`;
  return [
    ...(above >= CUTS ? [{ item, reason: `The instructions in the folders above it already have ${kb(above)}. Codex reads only the first 32 KB of all of them, so it gets nothing of this file.` }] : []),
    ...(above < CUTS && size > CUTS ? [{ item, reason: `It has ${kb(size)}. Codex reads only the first 32 KB of a project's instructions, so it doesn't get the end.` }] : []),
    ...(above < CUTS && size <= CUTS && size + above > CUTS ? [{ item, reason: `Together with the instructions in the folders above it, it has ${kb(size + above)}. Codex reads only the first 32 KB of all of them, so it doesn't get the end.` }] : []),
    ...(names.length > 0 ? [{ item, reason: `It pulls in ${names.slice(0, 5).map((name) => `@${name}`).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}. Codex sees only the name there, not the text.` }] : []),
  ];
}
