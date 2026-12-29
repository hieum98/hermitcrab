import { readdir, realpath, stat } from "node:fs/promises";
import { basename, join, sep } from "node:path";
import type { LeftOut } from "../../core/types.ts";
import { noteWithKey } from "../../guard/scanner.ts";
import { decode, readOrNull } from "../files.ts";

// Skills and servers that Claude Code has, but that don't stand in the user's own folders. They're named, not moved.

type Shape = Record<string, unknown>;
const record = (value: unknown): Shape => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Shape) : {});
/** Null for a file that's there but can't be read. */
const read = async (path: string): Promise<Shape | null> => {
  try {
    const bytes = await readOrNull(path);
    return bytes ? record(JSON.parse(decode(bytes))) : {};
  } catch {
    return null;
  }
};
const json = async (path: string) => (await read(path)) ?? {};
const isFile = (path: string) => stat(path).then((info) => info.isFile(), () => false);
const namesIn = async (path: string) => (await readdir(path).catch(() => [])).filter((name) => !name.startsWith(".")).sort();
const skillsIn = async (path: string) => {
  const found: string[] = [];
  for (const name of await namesIn(path)) if (await isFile(join(path, name, "SKILL.md"))) found.push(name);
  return found;
};
/** The Markdown files in a folder and below it, named the way Claude Code does: git/commit.md is git:commit. */
const textsIn = async (path: string, depth = 0): Promise<string[]> => {
  const found: string[] = [];
  for (const name of depth < 5 ? await namesIn(path) : []) {
    if (name.endsWith(".md") && (await isFile(join(path, name)))) found.push(basename(name, ".md"));
    else found.push(...(await textsIn(join(path, name), depth + 1)).map((below) => `${name}:${below}`));
  }
  return found;
};
const MORE = " Some more names in it can't be read or shown.";
/** Names for the report, without any that looks like a key. */
async function shown(names: string[]): Promise<{ fine: string[]; hasMore: boolean }> {
  const all = [...new Set(names)];
  const keys = await Promise.all(all.map(noteWithKey));
  return { fine: all.filter((_, n) => !keys[n]), hasMore: keys.includes(true) };
}

type Kind = "skills" | "commands" | "subagents" | "servers";
/** What a plugin holds, by name: in the usual folders, and where its plugin.json points to. `isWhole` is false when a part couldn't be read. */
async function heldBy(folder: string, plugin: string): Promise<{ held: Record<Kind, string[]>; isWhole: boolean }> {
  const held: Record<Kind, string[]> = { skills: [], commands: [], subagents: [], servers: [] };
  const root = await realpath(folder).catch(() => null);
  const manifest = await read(join(folder, ".claude-plugin/plugin.json"));
  let isWhole = root !== null && manifest !== null;
  /** A path from the plugin, only if it stays inside. */
  const inside = async (path: string) => {
    const real = await realpath(join(folder, path)).catch(() => null);
    return real !== null && root !== null && (real === root || real.startsWith(root + sep)) ? real : null;
  };
  const serversIn = (own: Shape | null) => {
    if (own === null) isWhole = false;
    held.servers.push(...Object.entries(record(own?.mcpServers ?? own)).filter(([, server]) => typeof server === "object" && server !== null).map(([name]) => name));
  };
  const look: Record<Kind, (path: string) => Promise<void>> = {
    skills: async (path) => void held.skills.push(...((await isFile(join(path, "SKILL.md"))) ? [path === root ? plugin : basename(path)] : await skillsIn(path))),
    commands: async (path) => void held.commands.push(...((await isFile(path)) ? [basename(path, ".md")] : await textsIn(path))),
    subagents: async (path) => void held.subagents.push(...((await isFile(path)) ? [basename(path, ".md")] : await textsIn(path))),
    servers: async (path) => serversIn(await read(path)),
  };
  for (const [kind, usual, field] of [["skills", "skills", "skills"], ["commands", "commands", "commands"], ["subagents", "agents", "agents"], ["servers", ".mcp.json", "mcpServers"]] as const) {
    const told = manifest?.[field];
    const isUsual = await stat(join(folder, usual)).then(() => true, () => false);
    for (const part of [...(isUsual ? [usual] : []), ...(told === undefined ? [] : [told].flat())]) {
      const path = typeof part === "string" ? await inside(part) : null;
      if (path !== null) await look[kind](path);
      else if (typeof part === "string") isWhole = false;
      else if (kind === "servers") serversIn(record(part));
      else held[kind].push(...Object.keys(record(part)));
    }
  }
  return { held, isWhole };
}

/** One line for each plugin that's switched on, with what it holds. */
async function plugins(home: string, settings: Shape): Promise<LeftOut[]> {
  const installed = record((await json(join(home, ".claude/plugins/installed_plugins.json"))).plugins);
  const out: LeftOut[] = [];
  // A plugin is named like name@shop. On is true, or a list of the versions that may be used.
  for (const [id] of Object.entries(record(settings.enabledPlugins)).filter(([name, on]) => name.includes("@") && on).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const name = id.split("@")[0] ?? id;
    const paths = [installed[id]].flat().map((entry) => record(entry).installPath).filter((path) => typeof path === "string");
    const parts = await Promise.all(paths.map((path) => heldBy(path, name)));
    const holds: string[] = [];
    let isWhole = parts.every((part) => part.isWhole);
    for (const kind of ["skills", "commands", "subagents", "servers"] as const) {
      const { fine, hasMore } = await shown(parts.flatMap(({ held }) => held[kind]));
      if (fine.length > 0) holds.push(`${kind} ${fine.join(", ")}`);
      if (hasMore) isWhole = false;
    }
    out.push({ item: `plugin ${name}`, reason: `A plugin belongs to Claude Code, so it isn't moved${holds.length > 0 ? `: ${holds.join("; ")}` : ""}.${isWhole ? "" : MORE}` });
  }
  return out;
}

/** Claude Code keeps the skills of a Claude account here, in one folder for each account that was signed in. */
export const ACCOUNT = "synced";
/** Those folders. Beside a skill of the user's own with that name, only the ones that hold skills. */
export async function accountFolders(home: string): Promise<{ names: string[]; isOwn: boolean }> {
  const root = join(home, ".claude/skills", ACCOUNT);
  const isOwn = await isFile(join(root, "SKILL.md"));
  const names: string[] = [];
  for (const name of await namesIn(root)) if ((await isFile(join(root, name, "manifest.json"))) && (!isOwn || (await skillsIn(join(root, name))).length > 0)) names.push(name);
  return { names, isOwn };
}

async function account(home: string, settings: Shape): Promise<LeftOut[]> {
  const root = join(home, ".claude/skills", ACCOUNT);
  const updated = await Promise.all((await accountFolders(home)).names.map(async (name) => {
    const { lastUpdated } = await json(join(root, name, "manifest.json"));
    return { name, at: Number(lastUpdated) || Date.parse(String(lastUpdated)) || 0 };
  }));
  const last = updated.sort((a, b) => b.at - a.at)[0]?.name;
  if (last === undefined) return [];
  const off = record(settings.skillOverrides);
  const { fine, hasMore } = await shown((await skillsIn(join(root, last))).filter((name) => off[`anthropic-skills:${name}`] !== "off" && off[name] !== "off"));
  if (fine.length === 0 && !hasMore) return [];
  return [{ item: "skills from your Claude account", reason: `Claude Code gets them from there, so they aren't moved${fine.length > 0 ? `: ${fine.join(", ")}` : ""}.${hasMore ? MORE : ""}` }];
}

/** What Claude Code gets from plugins and from the user's Claude account. */
export const listElsewhere = async (home: string, settings: Shape): Promise<LeftOut[]> => [...(await plugins(home, settings)), ...(await account(home, settings))];
