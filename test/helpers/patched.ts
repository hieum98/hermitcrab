// Run as its own process: one command on a computer where something goes wrong. "cut N" dies just before write number N
// in any of the watched folders, like a cut power cord. "no-links" can't make links, like some network disks.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import type { Terminal } from "../../src/cli/run.ts";

const [home = "", machine = "", how = "", at = "0", command = "", env = "{}", ...watched] = process.argv.slice(2);
let n = 0;
for (const name of ["writeFile", "rename", "rm", "mkdir", "rmdir", "link", "chmod", "unlink", "symlink"] as const) {
  const real = fs.promises[name] as (...args: unknown[]) => Promise<unknown>;
  (fs.promises as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
    const path = String(args[name === "symlink" ? 1 : 0]);
    if (how === "no-links" && name === "symlink") return Promise.reject(Object.assign(new Error("EPERM"), { code: "EPERM" }));
    if (how === "cut" && [home, ...watched].some((root) => path.startsWith(root)) && n++ === Number(at)) process.kill(process.pid, "SIGKILL");
    return real(...args);
  };
}
syncBuiltinESMExports();
const { run } = await import("../../src/cli/run.ts");
const said: string[] = [];
const terminal: Terminal = { interactive: true, say: (text) => void said.push(text), write: async () => "", ask: async (_, choices) => (choices.find((c) => c.key === "y") ?? choices[0])?.key ?? "" };
const code = await run(command.split(" "), { home, env: { HERMITCRAB_HOME: machine, ...(JSON.parse(env) as NodeJS.ProcessEnv) }, platform: "linux", now: new Date("2026-12-28T10:00:00Z"), terminal });
console.log(JSON.stringify({ code, writes: n, said: said.join("\n") }));
