// Run as its own process: applies a plan and dies just before write number N, like a cut power cord.
import { applyPlan } from "../../src/apply/apply.ts";
import type { Plan } from "../../src/core/types.ts";

const [home = "", machine = "", at = "0", plan = ""] = process.argv.slice(2);
const parsed = JSON.parse(plan, (key, value: unknown) => (key === "after" && typeof value === "string" ? new Uint8Array(Buffer.from(value, "base64")) : value)) as Plan;
await applyPlan(parsed, { home, machine }, { beforeWrite: (n) => { if (n === Number(at)) process.kill(process.pid, "SIGKILL"); } });
console.log("finished");
