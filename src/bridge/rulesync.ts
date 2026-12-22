import { execFile } from "node:child_process";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";

/** "collect" reads Claude Code's files into .rulesync/. "generate" writes Codex's files from it. */
export type Job = "collect" | "generate";

/**
 * Runs rulesync on a temporary home. It gets nothing of the user's environment
 * except what Node needs, because CLAUDE_CONFIG_DIR and similar would send it to the real files.
 */
export function runRulesync(home: string, job: Job): Promise<void> {
  // .ts while developing, .js once built.
  const worker = fileURLToPath(new URL(`./worker${extname(import.meta.url)}`, import.meta.url));
  const env: NodeJS.ProcessEnv = { HOME: home, USERPROFILE: home, HOME_DIR: home, TMPDIR: home, NO_COLOR: "1" };
  for (const name of ["PATH", "SystemRoot"]) if (process.env[name]) env[name] = process.env[name];
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [worker, job], { cwd: home, env, timeout: 120_000, maxBuffer: 1 << 26 }, (error) => {
      // rulesync's own message can quote file contents, so it isn't passed on.
      if (error) reject(new Error(`The converter (rulesync) stopped while running "${job}". Nothing was changed.`));
      else resolve();
    });
  });
}
