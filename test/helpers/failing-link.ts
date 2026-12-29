// Run as its own process: one command on a computer where every link fails with this error code.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import type { Choice, Terminal } from "../../src/cli/run.ts";

const [home = "", machine = "", code = "EPERM", command = "", env = "{}"] = process.argv.slice(2);
(fs.promises as unknown as Record<string, unknown>).symlink = () => Promise.reject(Object.assign(new Error(code), { code }));
syncBuiltinESMExports();
const { run } = await import("../../src/cli/run.ts");
const said: string[] = [];
const terminal: Terminal = { interactive: true, say: (text) => void said.push(text), write: async () => "", ask: async (_, choices: Choice[]) => (choices.find((c) => c.key === "y") ?? choices[0])?.key ?? "" };
const exit = await run(command.split(" "), { home, env: { HERMITCRAB_HOME: machine, ...(JSON.parse(env) as NodeJS.ProcessEnv) }, platform: "linux", now: new Date("2026-12-28T10:00:00Z"), terminal });
console.log(JSON.stringify({ code: exit, said: said.join("\n") }));
