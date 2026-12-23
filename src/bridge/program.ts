import { spawn } from "node:child_process";
import { access, constants, stat } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";

/** Where a program stands, or null when it isn't on this computer. */
export async function findProgram(name: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  const places = isAbsolute(name) || name.includes("/") ? [name] : (env.PATH ?? "").split(delimiter).filter(Boolean).flatMap((folder) => [name, ...(process.platform === "win32" ? [`${name}.cmd`, `${name}.exe`] : [])].map((file) => join(folder, file)));
  for (const path of places) {
    if (!(await stat(path).catch(() => null))?.isFile()) continue;
    if (await access(path, constants.X_OK).then(() => true, () => false)) return path;
  }
  return null;
}

/** Runs a program without a shell and gives what it printed, with `all` also what it printed as errors. Null when it fails, or takes longer than `seconds`. */
export function runProgram(path: string, args: string[], { cwd, env, input = "", seconds, all = false }: { cwd: string; env: NodeJS.ProcessEnv; input?: string; seconds: number; all?: boolean }): Promise<string | null> {
  return new Promise((resolve) => {
    // In a group of its own, so that what it started ends with it: npm's programs are scripts that start the real one.
    const child = spawn(path, args, { cwd, env, stdio: ["pipe", "pipe", all ? "pipe" : "ignore"], detached: process.platform !== "win32" });
    const kill = () => {
      try {
        if (process.platform === "win32" || child.pid === undefined) child.kill("SIGKILL");
        else process.kill(-child.pid, "SIGKILL");
      } catch {
        // It ended by itself.
      }
    };
    const stop = () => {
      kill();
      process.exit(130);
    };
    const finish = (out: string | null) => {
      clearTimeout(limit);
      process.off("SIGINT", stop);
      resolve(out);
    };
    // A program in another group doesn't get the user's Ctrl-C.
    process.once("SIGINT", stop);
    const limit = setTimeout(() => {
      kill();
      finish(null);
    }, seconds * 1000);
    const out: Buffer[] = [];
    for (const stream of [child.stdout, child.stderr]) stream?.on("data", (data: Buffer) => void out.push(data));
    child.stdin?.on("error", () => {}); // it may stop reading early
    child.stdin?.end(input);
    child.on("error", () => finish(null));
    child.on("close", (code) => finish(code === 0 ? Buffer.concat(out).toString("utf8") : null));
  });
}
