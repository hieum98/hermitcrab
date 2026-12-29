// Run as its own process: takes the lock again and again, and notes in a file when it's inside.
import { appendFileSync } from "node:fs";
import { withLock } from "../../src/machine/folder.ts";

const [folder = "", log = "", start = "0"] = process.argv.slice(2);
while (Date.now() < Number(start)); // all at once
for (let tries = 0; tries < 200; tries++) {
  const done = await withLock(folder, async () => {
    appendFileSync(log, `in ${process.pid}\n`);
    await new Promise((resolve) => setTimeout(resolve, 5));
    appendFileSync(log, `out ${process.pid}\n`);
    return true;
  }).catch(() => false);
  if (done) break;
  await new Promise((resolve) => setTimeout(resolve, 2));
}
