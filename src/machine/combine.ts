import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const isText = (bytes: Uint8Array) => !bytes.includes(0) && !new TextDecoder().decode(bytes).includes("\uFFFD");

/** Has git combine two edits of one text. Null when they overlap, or when it isn't text. */
export async function combineText(last: Uint8Array, here: Uint8Array, store: Uint8Array): Promise<Uint8Array | null> {
  if (![last, here, store].every(isText)) return null;
  const dir = await mkdtemp(join(tmpdir(), "hermitcrab-"));
  try {
    const names = ["here", "last", "store"].map((name) => join(dir, name));
    await Promise.all([here, last, store].map((bytes, i) => writeFile(names[i] ?? "", bytes, { mode: 0o600 })));
    return await new Promise((resolve, reject) => {
      const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", SystemRoot: process.env.SystemRoot };
      execFile("git", ["merge-file", "-p", "-q", ...names], { cwd: dir, env, encoding: "buffer", maxBuffer: 1 << 26 }, (error, stdout) => {
        if (!error) resolve(new Uint8Array(stdout));
        else if (typeof error.code === "number" && error.code > 0 && error.code < 128) resolve(null); // the number of overlaps
        else reject(new Error("Git couldn't compare two versions of a file. Is git installed?"));
      });
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
