import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { holdsKnownKey } from "../../guard/keys.ts";
import { decode, readOrNull } from "../files.ts";

/** A folder Claude Code was used in, as it was named then and as it really stands. */
export interface Folder {
  path: string;
  real: string;
}

/** Claude Code names a project's memory folder after its path, with a dash for every other sign. */
const slugOf = (path: string): string => path.replace(/[^A-Za-z0-9]/g, "-");

/** The home folder by each of its names: it can be reached through a link. */
export const homesOf = async (home: string): Promise<string[]> => [...new Set([home, await realpath(home).catch(() => home)])];

export const isHome = (slug: string, homes: string[]): boolean => homes.some((home) => slugOf(home) === slug);

/** What a project is called, going by its memory folder. */
export function nameOf(slug: string, homes: string[]): string {
  const home = homes.map(slugOf).find((h) => slug === h || slug.startsWith(`${h}-`));
  const name = slug.slice(home?.length ?? 0).replace(/^-+|-+$/g, "");
  return home === undefined ? `/${name}` : name || "home";
}

/** The projects that ~/.claude.json names and that still exist. Nothing else in that file is looked at. */
export async function projectFolders(home: string): Promise<Folder[]> {
  let names: string[];
  try {
    const account = await readOrNull(join(home, ".claude.json"));
    names = account ? Object.keys((JSON.parse(decode(account)) as { projects?: object } | null)?.projects ?? {}) : [];
  } catch {
    return []; // the collector tells the user
  }
  const homes = await homesOf(home);
  const found: Folder[] = [];
  for (const path of names) {
    // A name ends up in Codex's instructions, so it can't bring lines of its own.
    if (!isAbsolute(path) || /[\p{Cc}\u2028\u2029`]/u.test(path) || holdsKnownKey(path)) continue;
    const real = await realpath(path).catch(() => null);
    if (!real || homes.includes(real) || !(await stat(real)).isDirectory()) continue;
    if (homes.some((h) => [".claude", ".codex", ".agents"].some((own) => `${real}${sep}`.startsWith(join(h, own) + sep)))) continue;
    found.push({ path, real });
  }
  return found;
}

/** A path as the user would write it. */
export function shown(path: string, homes: string[]): string {
  const inside = homes.map((home) => relative(home, path)).find((rest) => rest && !rest.startsWith("..") && !isAbsolute(rest));
  return inside === undefined ? path : `~/${inside.split(sep).join("/")}`;
}

/** The folder behind each project's name. A name that two folders share is left out. */
export async function foldersByName(home: string): Promise<Map<string, string>> {
  const homes = await homesOf(home);
  const byName = new Map<string, Folder[]>();
  for (const folder of await projectFolders(home)) {
    const name = nameOf(slugOf(folder.path), homes);
    byName.set(name, [...(byName.get(name) ?? []), folder]);
  }
  return new Map([...byName].filter(([, same]) => new Set(same.map((folder) => folder.real)).size === 1).map(([name, [first]]) => [name, shown((first as Folder).path, homes)]));
}
