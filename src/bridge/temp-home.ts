import { mkdtemp, readdir, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PREFIX = "hermitcrab-";
const DAY = 24 * 60 * 60 * 1000;

/** Runs `fn` with an empty folder only this user can read, and always deletes it afterwards. */
export async function withTempHome<T>(fn: (home: string) => Promise<T>): Promise<T> {
  await removeStale();
  const home = await realpath(await mkdtemp(join(tmpdir(), PREFIX)));
  try {
    return await fn(home);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

/** Folders a killed run left behind. A day old, so a run that's still going keeps its own. */
async function removeStale(): Promise<void> {
  for (const name of await readdir(tmpdir())) {
    if (!name.startsWith(PREFIX)) continue;
    const path = join(tmpdir(), name);
    const info = await stat(path).catch(() => null);
    if (!info || info.uid !== (process.getuid?.() ?? info.uid) || Date.now() - info.mtimeMs < DAY) continue;
    await rm(path, { recursive: true, force: true }).catch(() => {});
  }
}
