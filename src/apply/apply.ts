import { createHash, randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, readdir, readFile, readlink, realpath, rename, rm, rmdir, stat, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { shownPath } from "../core/paths.ts";
import { UserError, type Change, type Plan, type Written } from "../core/types.ts";
import { readJson, writeJson, writeSafely } from "../machine/folder.ts";

// The only part of Hermitcrab that changes an AI's files.

export interface Places {
  /** The home folder the plan's paths start from. */
  home: string;
  /** Hermitcrab's own folder, for backups and for what it wrote. */
  machine: string;
}

const Item = z.object({
  path: z.string(),
  /** Where the file really stands, when a link leads there. */
  real: z.string(),
  before: z.object({ hash: z.string(), mode: z.number(), backup: z.string() }).nullable(),
  after: z.string().nullable(),
  /** What written.json said about this file before the run. */
  written: z.string().nullable(),
  /** Set when this is a link in a project and not a file. */
  link: z.string().optional(),
  /** Which link this run made, so that one the user made later isn't taken for it. */
  made: z.string().optional(),
  /** The user had deleted this link before the undo began. */
  gone: z.literal(true).optional(),
});
type Item = z.infer<typeof Item>;

const Manifest = z.object({
  time: z.string(),
  target: z.string(),
  home: z.string(),
  /** applying and undoing: cut off unless this run is still going. done: can be undone. */
  state: z.enum(["applying", "done", "undoing", "undone", "put-back"]),
  items: z.array(Item),
  /** Folders this run made, the deepest last. */
  folders: z.array(z.string()),
});
type Manifest = z.infer<typeof Manifest>;

const hash = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const writtenPath = (machine: string) => join(machine, "written.json");

/** What Hermitcrab last wrote, as path -> hash. */
export async function readWritten(machine: string): Promise<Written> {
  return (await readJson(writtenPath(machine), z.record(z.string(), z.string()))) ?? {};
}

/** Null for what isn't there. What can't be looked at is another matter. */
function ifMissing(error: NodeJS.ErrnoException): null {
  if (["ENOENT", "ENOTDIR"].includes(error.code ?? "")) return null;
  throw error;
}

async function current(path: string): Promise<{ bytes: Uint8Array; mode: number } | null> {
  try {
    const [bytes, info] = [await readFile(path), await stat(path)];
    return { bytes, mode: info.mode & 0o777 };
  } catch (error) {
    return ifMissing(error as NodeJS.ErrnoException);
  }
}

/** Tells one link from another that leads to the same place. */
async function markOf(path: string): Promise<string | undefined> {
  const info = await lstat(path, { bigint: true }).catch(() => null);
  return info ? `${info.ino}:${info.ctimeNs}` : undefined;
}

/** What stands at a path. For a place where only a link may stand, that's the link itself and never what it leads to. */
async function standing(path: string, isLink: boolean): Promise<{ bytes: Uint8Array; hash: string; mode: number } | null> {
  if (!isLink) {
    const now = await current(path);
    return now && { ...now, hash: hash(now.bytes) };
  }
  const info = await lstat(path).catch(ifMissing);
  if (!info) return null;
  const bytes = new TextEncoder().encode(info.isSymbolicLink() ? await readlink(path) : "");
  return { bytes, mode: 0, hash: info.isSymbolicLink() ? hash(bytes) : "not a link" };
}

/** The only thing that may be made outside the home folder: a project's AGENTS.md, as a link to the CLAUDE.md beside it. */
async function linkPlace({ path, link = "", action, before }: Change, home: string): Promise<string> {
  const isOurs = isAbsolute(path) && basename(path) === "AGENTS.md" && ["CLAUDE.md", ".claude/CLAUDE.md"].includes(link) && action === "create" && before === null;
  if (!isOurs) throw new UserError("unsafe-path", "The plan names a link that Hermitcrab doesn't make, so nothing was changed.");
  if (!(await stat(join(dirname(path), link)).catch(() => null))?.isFile()) throw new UserError("unsafe-path", changedSince(path, home).message);
  return join(await realpath(dirname(path)), basename(path));
}

/** A disk that can't hold links, or a folder that can't be written after all. Other errors, like a full disk, can pass. */
const CANT_LINK = new Set(["EPERM", "EACCES", "EROFS", "ENOSYS", "ENOTSUP", "EOPNOTSUPP", "EINVAL", "UNKNOWN"]);

/** Follows a link to the file it means, also when that file isn't there yet, so that writing doesn't replace the link. */
async function realPath(home: string, path: string): Promise<string> {
  const full = join(home, path);
  const inside = relative(home, full);
  if (!inside || inside.startsWith("..") || path.startsWith(sep) || path.includes("\0")) throw new UserError("unsafe-path", "The plan names a file outside your home folder, so nothing was changed.");
  return follow(full);
}

async function follow(path: string, steps = 0): Promise<string> {
  const real = await realpath(path).catch(() => null);
  if (real) return real;
  const target = await readlink(path).catch(() => null);
  if (target === null) return path;
  if (steps > 20) throw new UserError("failed", `The link ${path} leads in a circle, so nothing was changed.`);
  return follow(resolve(dirname(path), target), steps + 1);
}

/** What stops a run halfway because a file isn't as the user saw it. */
const changedSince = (path: string, home: string) => new UserError("changed", `${shownPath(path, home)} changed since the plan was shown. Nothing was changed. Run the same command again to see a new plan.`);

/** Puts bytes in place in one step: a reader sees the old file or the new one. */
async function put(path: string, bytes: Uint8Array, mode: number): Promise<void> {
  const temp = `${path}.hermitcrab-${randomUUID().slice(0, 8)}`;
  try {
    await writeFile(temp, bytes, { mode: 0o600, flush: true });
    await chmod(temp, mode);
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

/** A link that couldn't be made. */
export interface Missed {
  path: string;
  code: string;
  /** Whether trying again can help. */
  canPass: boolean;
}

/** Writes a plan the user agreed to. Backs up first, and puts everything back if any step fails. `run` is empty when nothing was written. */
export async function applyPlan(plan: Plan, places: Places, hooks: { beforeWrite?: (n: number) => void } = {}): Promise<{ run: string; missed: Missed[] }> {
  if (plan.changes.length === 0) return { run: "", missed: [] };
  const written = await readWritten(places.machine);
  const work: { change: Change; item: Item; mode: number }[] = [];
  const id = await nextRun(places.machine);
  const folder = join(places.machine, "runs", id);

  for (const [n, change] of plan.changes.entries()) {
    const isLink = change.link !== undefined;
    const real = isLink ? await linkPlace(change, places.home) : await realPath(places.home, change.path);
    const now = await standing(real, isLink);
    if ((now?.hash ?? null) !== change.before) {
      throw changedSince(change.path, places.home);
    }
    const before = now && { hash: now.hash, mode: now.mode, backup: `files/${n}` };
    if (now && before) await writeSafely(join(folder, before.backup), now.bytes);
    const item: Item = { path: change.path, real, before, after: change.after && hash(change.after), written: written[change.path] ?? null, ...(isLink && { link: change.link }) };
    // An AI's settings can hold keys, so a new file is for the user only.
    const old = now?.mode ?? 0o600;
    const mode = change.executable ? old | 0o100 : change.shared ? old : old & ~0o111;
    work.push({ change, item, mode });
  }

  const manifest: Manifest = { time: new Date().toISOString(), target: plan.target, home: places.home, state: "applying", items: work.map((w) => w.item), folders: await missingFolders(work.filter((w) => w.change.after).map((w) => w.item.real)) };
  await writeJson(join(folder, "manifest.json"), manifest);

  const missed: Missed[] = [];
  try {
    for (const path of manifest.folders) await mkdir(path, { recursive: true });
    for (const [n, { change, item, mode }] of work.entries()) {
      hooks.beforeWrite?.(n);
      const now = await standing(item.real, change.link !== undefined);
      if ((now?.hash ?? null) !== change.before) throw new Error(`${shownPath(change.path, places.home)} changed meanwhile`);
      if (change.link !== undefined) {
        // This never replaces anything: it fails when something stands there. Any other error is about that one project.
        const code = await symlink(change.link, item.real).then(() => null, (error: NodeJS.ErrnoException) => {
          if (error.code === "EEXIST" || !error.code) throw error;
          return error.code;
        });
        if (code !== null) missed.push({ path: change.path, code, canPass: !CANT_LINK.has(code) });
        else {
          item.made = await markOf(item.real);
          await writeJson(join(folder, "manifest.json"), manifest);
        }
      } else if (change.after) await put(item.real, change.after, mode);
      else await rm(item.real);
    }
    // A removed skill shouldn't leave its empty folders behind. The folder that holds all skills stays.
    for (const { change, item } of work.filter((w) => !w.change.after)) {
      for (let [at, depth] = [dirname(item.real), change.path.split("/").length - 1]; depth > 2; [at, depth] = [dirname(at), depth - 1]) if (!(await rmdir(at).then(() => true, () => false))) break;
    }
    const next = { ...written };
    const items = manifest.items.filter(({ path }) => !missed.some((one) => one.path === path));
    for (const { path, after } of items) {
      if (after) next[path] = after;
      else delete next[path];
    }
    await writeJson(writtenPath(places.machine), next);
    await writeJson(join(folder, "manifest.json"), { ...manifest, items, state: items.length > 0 ? "done" : "put-back" });
    if (items.length === 0) return { run: "", missed };
  } catch (error) {
    const { skipped, stuck = [] } = await putBack(folder, manifest, places.machine, "put-back");
    const name = (paths: string[]) => paths.map((path) => shownPath(path, places.home)).join(", ");
    const except = [...(skipped.length > 0 ? [`those someone else changed: ${name(skipped)}`] : []), ...(stuck.length > 0 ? [`those that can't be reached: ${name(stuck)}`] : [])];
    const rest = except.length > 0 ? `The files were put back as they were, except ${except.join(", and ")}.` : "Every file was put back as it was, so nothing changed.";
    throw new UserError("failed", `Writing stopped (${error instanceof Error ? error.message : "unknown reason"}). ${rest}`);
  }
  return { run: id, missed };
}

/** A run that was cut off can leave the new file beside the old one, under the name `put` gave it. */
async function removeHalfWritten(path: string): Promise<void> {
  const start = `${basename(path)}.hermitcrab-`;
  for (const name of await readdir(dirname(path)).catch(() => [])) {
    if (name.startsWith(start) && /^[0-9a-f]{8}$/.test(name.slice(start.length))) await rm(join(dirname(path), name), { force: true });
  }
}

/** The folders that don't exist yet above these files, from the top down. */
async function missingFolders(files: string[]): Promise<string[]> {
  const missing = new Set<string>();
  for (const file of files) {
    for (let at = dirname(file); !missing.has(at) && !(await stat(at).catch(() => null)); at = dirname(at)) missing.add(at);
  }
  return [...missing].sort((a, b) => a.length - b.length);
}

/** What came of undoing. `skipped`: changed by someone since. `stuck`: links in a folder that can't be reached or written. */
export interface PutBack {
  restored: string[];
  skipped: string[];
  stuck?: string[];
}

/** Takes away a link that this run made. Null when it was gone already. */
async function removeLink({ real, made }: Item): Promise<keyof PutBack | null> {
  try {
    const now = await standing(real, true);
    if (!now) return (await stat(dirname(real)).catch(ifMissing)) ? null : "stuck";
    if (made === undefined || made !== (await markOf(real))) return "skipped";
    await rm(real);
    return "restored";
  } catch {
    return "stuck";
  }
}

/** Brings back what a run changed. A file that someone edited since, or whose backup is damaged, is skipped. */
async function putBack(folder: string, manifest: Manifest, machine: string, state: "undone" | "put-back"): Promise<PutBack> {
  const got = { restored: [] as string[], skipped: [] as string[], stuck: [] as string[] };
  const { restored, skipped } = got;
  const written = await readWritten(machine);
  const forget = (item: Item) => {
    if (item.written) written[item.path] = item.written;
    else delete written[item.path];
  };
  if (manifest.state === "done") for (const item of manifest.items) if (item.link !== undefined && (await standing(item.real, true).catch(() => item)) === null) item.gone = true;
  if (state === "undone") await writeJson(join(folder, "manifest.json"), { ...manifest, state: "undoing" });
  for (const item of [...manifest.items].reverse()) {
    if (item.link !== undefined) {
      const came = await removeLink(item);
      if (came) got[came].push(item.path);
      // A link that the user deleted before the undo stays known, so it isn't offered again.
      if (came === "restored" || (came === null && !item.gone)) forget(item);
      continue;
    }
    await removeHalfWritten(item.real);
    const now = await standing(item.real, false);
    const is = now?.hash ?? null;
    const was = item.before?.hash ?? null;
    const backup = item.before && (await readFile(join(folder, item.before.backup)).catch(() => null));
    const needsBackup = item.before !== null && (is !== was || now?.mode !== item.before.mode);
    if ((is !== was && is !== item.after) || (needsBackup && (!backup || hash(backup) !== was))) {
      skipped.push(item.path);
      continue;
    }
    if (needsBackup && item.before && backup) {
      await mkdir(dirname(item.real), { recursive: true });
      await put(item.real, backup, item.before.mode);
    } else if (!item.before && now) await rm(item.real);
    if (is !== was || is === item.after) restored.push(item.path);
    forget(item);
  }
  // Only folders this run made, and only while they're empty.
  for (const path of [...manifest.folders].reverse()) await rmdir(path).catch(() => {});
  await writeJson(writtenPath(machine), written);
  await writeJson(join(folder, "manifest.json"), { ...manifest, state });
  return { restored: restored.reverse(), skipped: skipped.reverse(), ...(got.stuck.length > 0 && { stuck: got.stuck.reverse() }) };
}

/** Later runs get names that sort later, even within one millisecond or with a clock that runs behind. */
async function nextRun(machine: string): Promise<string> {
  const last = (await readdir(join(machine, "runs")).catch(() => [])).sort().at(-1)?.split("-")[0] ?? "";
  const now = new Date().toISOString().replace(/[-:.]/g, "");
  return `${now > last ? now : `${last}0`}-${randomUUID().slice(0, 8)}`;
}

async function runs(machine: string): Promise<{ folder: string; manifest: Manifest }[]> {
  const root = join(machine, "runs");
  const out: { folder: string; manifest: Manifest }[] = [];
  for (const id of (await readdir(root).catch(() => [])).sort()) {
    const manifest = await readJson(join(root, id, "manifest.json"), Manifest);
    if (manifest) out.push({ folder: join(root, id), manifest });
  }
  return out;
}

const latest = async (places: Places) => (await runs(places.machine)).filter((run) => run.manifest.state === "done" && run.manifest.home === places.home).at(-1);

/** What undo would put back: the files of the last run that wasn't undone yet. Null when there's none. */
export async function lastRun(places: Places): Promise<{ time: string; files: { path: string; isNew: boolean }[] } | null> {
  const last = await latest(places);
  return last ? { time: last.manifest.time, files: last.manifest.items.map((item) => ({ path: item.path, isNew: item.before === null })) } : null;
}

const cutOff = async (places: Places) => (await runs(places.machine)).filter((run) => ["applying", "undoing"].includes(run.manifest.state) && run.manifest.home === places.home);

/** Whether a run was cut off and not put back yet. */
export const wasCutOff = async (places: Places): Promise<boolean> => (await cutOff(places)).length > 0;

/** Undoes the last run that wasn't undone yet. Null when there's none. */
export async function undoLast(places: Places): Promise<PutBack | null> {
  const last = await latest(places);
  return last ? putBack(last.folder, last.manifest, places.machine, "undone") : null;
}

/** Puts back what a cut-off run wrote, and finishes an undo that was cut off. */
export async function putBackCutOff(places: Places): Promise<PutBack> {
  const all = { restored: [] as string[], skipped: [] as string[], stuck: [] as string[] };
  for (const run of (await cutOff(places)).reverse()) {
    const got = await putBack(run.folder, run.manifest, places.machine, run.manifest.state === "undoing" ? "undone" : "put-back");
    all.restored.push(...got.restored);
    all.skipped.push(...got.skipped);
    all.stuck.push(...(got.stuck ?? []));
  }
  return all;
}

/** Puts back a run that was cut off, for example by a power cut. Returns the files it brought back. */
export const recover = async (places: Places): Promise<string[]> => (await putBackCutOff(places)).restored;
