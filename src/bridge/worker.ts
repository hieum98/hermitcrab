// Runs in its own process, with a temporary folder as both home and current folder.
import { generate, importFromTool } from "rulesync";

const FEATURES = ["rules", "skills", "subagents", "commands", "mcp"] as const;

if (process.argv[2] === "import") {
  await importFromTool({ target: "claudecode", global: true, silent: false, features: [...FEATURES] });
} else {
  await generate({ targets: ["codexcli"], global: true, silent: false, features: FEATURES.filter((f) => f !== "commands") });
}
