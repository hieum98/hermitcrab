// Run as its own process: a port that dies just before write number N to the home folder, like a cut power cord.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import type { Terminal } from "../../src/cli/run.ts";

const [home = "", machine = "", at = "0", command = ""] = process.argv.slice(2);
let n = 0;
const watched = ["writeFile", "rename", "rm", "mkdir", "rmdir", "link", "chmod", "unlink"] as const;
for (const name of watched) {
  const real = fs.promises[name] as (...args: unknown[]) => Promise<unknown>;
  (fs.promises as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
    if (String(args[0]).startsWith(home) && n++ === Number(at)) process.kill(process.pid, "SIGKILL");
    return real(...args);
  };
}
syncBuiltinESMExports();
const { run } = await import("../../src/cli/run.ts");
// Goes through the groups once, as the other answers do, and then says yes.
let walked = false;
const list = (question: string) => question.startsWith("Save ") && !walked && (walked = true);
const terminal: Terminal = { interactive: true, say: () => {}, write: async () => "", ask: async (question, choices) => (list(question) && choices.some((c) => c.key === "o") ? "c" : (choices.find((c) => ["a", "y", "e"].includes(c.key)) ?? choices[0])?.key ?? "") };
const code = await run(command.split(" "), { home, env: { HERMITCRAB_HOME: machine }, platform: "linux", now: new Date("2026-12-22T10:00:00Z"), terminal });
console.log(`finished ${code} after ${n}`);
