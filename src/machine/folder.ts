import { randomUUID } from "node:crypto";
import { chmod, link, mkdir, readdir, readFile, rename, rm, rmdir, stat, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, join, posix, win32 } from "node:path";
import { z } from "zod";
import { UserError } from "../core/types.ts";

/** Where Hermitcrab keeps what this computer remembers. */
export function machineFolder(env: NodeJS.ProcessEnv, platform: string, home: string): string {
  if (env.HERMITCRAB_HOME) return env.HERMITCRAB_HOME;
  if (platform === "win32") return win32.join(env.LOCALAPPDATA ?? win32.join(home, "AppData", "Local"), "hermitcrab");
  if (platform === "darwin") return posix.join(home, "Library/Application Support/hermitcrab");
  return posix.join(env.XDG_DATA_HOME || posix.join(home, ".local/share"), "hermitcrab");
}

const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Reads one of Hermitcrab's own files. Null when it isn't there. A damaged file stops the run and stays as it is. */
export async function readJson<T>(path: string, schema: z.ZodType<T>): Promise<T | null> {
  let bytes: Uint8Array;
  try {
    bytes = await readFile(path);
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
  try {
    return schema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    throw new UserError("damaged", `${path} is damaged, so Hermitcrab stopped. Nothing was changed. Put back a good copy of that file, or move it away to start fresh.`);
  }
}

/** Writes a file so that a reader sees the old one or the new one, never half of it. Only the user can read it. */
export async function writeSafely(path: string, content: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await writeFile(temp, content, { mode: 0o600, flush: true });
    await rename(temp, path);
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
}

export const writeJson = (path: string, value: unknown): Promise<void> => writeSafely(path, `${JSON.stringify(value, null, 2)}\n`);

const Lock = z.object({ pid: z.number(), host: z.string(), since: z.string() });

/** Runs `fn` while no other run works in this folder. */
export async function withLock<T>(folder: string, fn: () => Promise<T>): Promise<T> {
  const path = join(folder, "lock");
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await chmod(folder, 0o700);
  const mine = `${path}.${randomUUID()}`;
  await writeFile(mine, JSON.stringify({ pid: process.pid, host: hostname(), since: new Date().toISOString() }), { mode: 0o600 });
  try {
    // A link either appears whole or fails because the name is taken, so two runs can't both get it.
    while (!(await link(mine, path).then(() => true, (error: NodeJS.ErrnoException) => { if (error.code === "EEXIST") return false; throw error; }))) await clearDead(path);
  } finally {
    await rm(mine, { force: true });
  }
  try {
    await clearScraps(folder);
    return await fn();
  } finally {
    await rm(path, { force: true });
  }
}

/** Removes what a run that was cut off left half written. Only the run that holds the lock may do this. */
async function clearScraps(folder: string): Promise<void> {
  for (const name of await readdir(folder, { recursive: true })) {
    if (/\.[0-9a-f]{8}\.tmp$/.test(name)) await rm(join(folder, name), { force: true });
    if (!/^lock\.[0-9a-f-]{36}$/.test(name)) continue;
    const lock = Lock.safeParse(tryJson((await readText(join(folder, name))) ?? ""));
    if (lock.success && lock.data.host === hostname() && !isAlive(lock.data.pid)) await rm(join(folder, name), { force: true });
  }
}

const readText = (path: string) => readFile(path, "utf8").catch((error) => { if (missing(error)) return null; throw error; });

/** Removes the lock of a run that's gone, or throws because a run is still going. */
async function clearDead(path: string): Promise<void> {
  const text = await readText(path);
  if (text === null || !checkDead(path, text)) return;
  // Several runs can see the same dead lock. Only the one that makes this folder may remove it, after
  // looking again, so nobody removes a lock that a live run just took.
  const guard = `${path}.clearing`;
  if (!(await mkdir(guard).then(() => true, () => false))) {
    const age = Date.now() - ((await stat(guard).catch(() => null))?.mtimeMs ?? Date.now());
    if (age > 10_000) throw new UserError("busy", `A run stopped while clearing an old lock. Nothing was changed. If nothing is running, delete ${path} and ${guard}.`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return;
  }
  try {
    if ((await readText(path)) === text) await rm(path, { force: true });
  } finally {
    await rmdir(guard);
  }
}

/** True when the run that took this lock is gone. */
function checkDead(path: string, text: string): boolean {
  const parsed = Lock.safeParse(tryJson(text));
  if (!parsed.success) throw new UserError("busy", `Another run may be going: ${path} can't be read. Nothing was changed. If nothing is running, delete that file.`);
  const { pid, host, since } = parsed.data;
  if (host !== hostname()) throw new UserError("busy", `Hermitcrab is running on ${host} since ${since}. Nothing was changed. If that run is gone, delete ${path}.`);
  if (isAlive(pid)) throw new UserError("busy", `Hermitcrab is already running (process ${pid}). Nothing was changed. Try again when it's done. If that process is something else, delete ${path}.`);
  return true;
}

const tryJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}
