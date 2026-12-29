#!/usr/bin/env node
import { homedir } from "node:os";
import { run } from "./run.ts";
import { terminal } from "./terminal.ts";

// Whoever reads the output can stop early, as `| head` does. The run still goes on to its end.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code !== "EPIPE") throw error;
});
process.exitCode = await run(process.argv.slice(2), { home: homedir(), env: process.env, platform: process.platform, now: new Date(), terminal: terminal(process.stdin, process.stdout) });
