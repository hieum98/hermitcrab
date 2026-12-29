import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, sep } from "node:path";
import { shownPath } from "../../core/paths.ts";
import { holdsKnownKey } from "../../guard/keys.ts";
import { scanForKeys } from "../../guard/scanner.ts";
import { decode, ODD, readOrNull } from "../files.ts";

/** A folder Claude Code was used in, as it was named then and as it really stands. */
export interface Folder {
  path: string;
  real: string;
}

export interface Projects {
  /** The home folder by each of its names: it can be reached through links. */
  homes: string[];
  /** The projects that ~/.claude.json names and that still exist. */
  folders: Folder[];
  /** Folders it names that aren't there any more. */
  gone: string[];
  /** Folders whose name can't be shown or written. */
  hidden: string[];
  /** The file is there but can't be read, so nobody knows the projects. */
  isUnread: boolean;
}

/** Claude Code names a project's memory folder after its path, with a dash for every other sign. */
const slugOf = (path: string): string => path.replace(/[^A-Za-z0-9]/g, "-");

export const isHome = (slug: string, homes: string[]): boolean => homes.some((home) => slugOf(home) === slug);

/** What a project is called, going by its memory folder. "home" is the home folder itself. */
export function nameOf(slug: string, homes: string[]): string {
  const home = homes.map(slugOf).find((h) => slug === h || slug.startsWith(`${h}-`));
  if (home === undefined) return `/${slug.replace(/^-/, "")}`;
  const name = slug.slice(home.length + 1);
  return name === "home" ? "~/home" : name || "home";
}

const realOf = (path: string) => realpath(path).catch(() => null);
const isFolder = (path: string) => stat(path).then((info) => info.isDirectory(), () => false);

/** Looks up the projects. Nothing else in ~/.claude.json is looked at. */
export async function readProjects(home: string): Promise<Projects> {
  const top = (await realOf(home)) ?? home;
  const found: Projects = { homes: [...new Set([home, top])], folders: [], gone: [], hidden: [], isUnread: false };
  let names: string[];
  try {
    const account = await readOrNull(join(home, ".claude.json"));
    names = account ? Object.keys((JSON.parse(decode(account)) as { projects?: object } | null)?.projects ?? {}).filter(isAbsolute) : [];
  } catch {
    return { ...found, isUnread: true }; // the collector tells the user
  }
  const own = await Promise.all([".claude", ".codex", ".agents"].map(async (name) => (await realOf(join(home, name))) ?? join(top, name)));
  const isIn = (path: string, folder: string) => path === folder || path.startsWith(folder + sep);
  const fine = names.filter((path) => !ODD.test(path) && !holdsKnownKey(path));
  const withKey = new Set((await scanForKeys(fine.join("\n"))).map((line) => fine[line - 1]));
  for (const path of names) {
    const real = await realOf(path);
    if (real && isIn(real, top) && path.endsWith(real.slice(top.length))) {
      const name = path.slice(0, path.length - (real.length - top.length));
      if (!found.homes.includes(name) && (await realOf(name)) === top) found.homes.push(name);
    }
    if (!real) found.gone.push(path);
    else if (real === top || !(await isFolder(real)) || own.some((folder) => isIn(real, folder))) continue;
    else if (!fine.includes(path) || withKey.has(path)) found.hidden.push(path);
    else found.folders.push({ path, real });
  }
  return found;
}

/** Where the memory of one project belongs. */
export interface Place {
  /** Its folder, when it's sure which one that is. */
  heading?: string;
  /** Every folder it can belong to: Claude Code gives look-alikes one memory. */
  folders: string[];
}

/** The folders behind each project's name, as the user would write them. */
export function placesByName({ homes, folders, gone, hidden }: Projects): Map<string, Place> {
  const byName = new Map<string, Map<string, string | null>>(); // by the real folder; null: it can't be named
  const add = (path: string, real: string, shown: string | null) => {
    const name = nameOf(slugOf(path), homes);
    const same = byName.get(name) ?? new Map<string, string | null>();
    if (!same.has(real)) same.set(real, shown);
    byName.set(name, same);
  };
  // A name ends up between backticks in Codex's instructions.
  for (const { path, real } of folders) for (const by of [path, real]) add(by, real, path.includes("`") ? null : shownPath(path, ...homes));
  for (const path of [...gone, ...hidden]) add(path, path, null);
  return new Map([...byName].map(([name, same]) => {
    const shown = [...same.values()].filter((path) => path !== null);
    return [name, { ...(same.size === 1 && shown[0] !== undefined && { heading: shown[0] }), folders: shown }];
  }));
}
