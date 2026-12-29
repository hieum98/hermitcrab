import { readdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { LeftOut } from "../../core/types.ts";
import { holdsKnownKey } from "../../guard/keys.ts";
import { decode, readOrNull } from "../files.ts";

// Skills and servers that Claude Code has, but that don't stand in the user's own folders. They're named, not moved.

type Shape = Record<string, unknown>;
const record = (value: unknown): Shape => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Shape) : {});
const json = async (path: string): Promise<Shape> => {
  try {
    return record(JSON.parse(decode((await readOrNull(path)) ?? new Uint8Array())));
  } catch {
    return {};
  }
};
const namesIn = async (path: string) => (await readdir(path).catch(() => [])).filter((name) => !name.startsWith(".")).sort();
const skillsIn = async (path: string) => {
  const found: string[] = [];
  for (const name of await namesIn(path)) if ((await stat(join(path, name, "SKILL.md")).catch(() => null))?.isFile()) found.push(name);
  return found;
};
const textsIn = async (path: string) => (await namesIn(path)).filter((name) => name.endsWith(".md")).map((name) => basename(name, ".md"));
const list = (what: string, names: string[]) => {
  const fine = [...new Set(names)].filter((name) => !holdsKnownKey(name));
  return fine.length > 0 ? [`${what} ${fine.join(", ")}`] : [];
};

/** One line for each plugin that's switched on, with what it holds. */
async function plugins(home: string, settings: Shape): Promise<LeftOut[]> {
  const installed = record((await json(join(home, ".claude/plugins/installed_plugins.json"))).plugins);
  const out: LeftOut[] = [];
  // A plugin is named like name@shop. On is true, or a list of the versions that may be used.
  for (const [id] of Object.entries(record(settings.enabledPlugins)).filter(([name, on]) => name.includes("@") && on).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const held: Record<"skills" | "commands" | "subagents" | "servers", string[]> = { skills: [], commands: [], subagents: [], servers: [] };
    for (const { installPath } of (Array.isArray(installed[id]) ? installed[id] : []).map(record)) {
      if (typeof installPath !== "string") continue;
      held.skills.push(...(await skillsIn(join(installPath, "skills"))));
      held.commands.push(...(await textsIn(join(installPath, "commands"))));
      held.subagents.push(...(await textsIn(join(installPath, "agents"))));
      const own = await json(join(installPath, ".mcp.json"));
      held.servers.push(...Object.keys(record(own.mcpServers ?? own)), ...Object.keys(record((await json(join(installPath, ".claude-plugin/plugin.json"))).mcpServers)));
    }
    const holds = Object.entries(held).flatMap(([what, names]) => list(what, names));
    out.push({ item: `plugin ${id.split("@")[0]}`, reason: `A plugin belongs to Claude Code, so it isn't moved${holds.length > 0 ? `: ${holds.join("; ")}` : ""}.` });
  }
  return out;
}

/** Claude Code keeps the skills of a Claude account here, in one folder for each account that was signed in. */
export const ACCOUNT = "synced";
export async function isFromAccount(folder: string): Promise<boolean> {
  if ((await stat(join(folder, "SKILL.md")).catch(() => null)) !== null) return false;
  for (const name of await namesIn(folder)) if ((await stat(join(folder, name, "manifest.json")).catch(() => null)) !== null) return true;
  return false;
}

async function account(home: string, settings: Shape): Promise<LeftOut[]> {
  const root = join(home, ".claude/skills", ACCOUNT);
  if (!(await isFromAccount(root))) return [];
  const updated = await Promise.all((await namesIn(root)).map(async (name) => ({ name, at: Number((await json(join(root, name, "manifest.json"))).lastUpdated) || 0 })));
  const last = updated.sort((a, b) => b.at - a.at)[0]?.name ?? "";
  const off = record(settings.skillOverrides);
  const names = list("", (await skillsIn(join(root, last))).filter((name) => off[`anthropic-skills:${name}`] !== "off" && off[name] !== "off"));
  return names.length > 0 ? [{ item: "skills from your Claude account", reason: `Claude Code gets them from there, so they aren't moved:${names[0]}.` }] : [];
}

/** What Claude Code gets from plugins and from the user's Claude account. */
export const listElsewhere = async (home: string, settings: Shape): Promise<LeftOut[]> => [...(await plugins(home, settings)), ...(await account(home, settings))];
