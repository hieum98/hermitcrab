import { execFile } from "node:child_process";
import { cp, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { home } from "../helpers/homes.ts";

const run = promisify(execFile);
const root = new URL("../..", import.meta.url).pathname;

/** Folder -> what it may import: other folders of ours, and packages. From the blueprint. */
const ALLOWED: Record<string, { ours: string[]; packages: RegExp }> = {
  core: { ours: [], packages: /^zod$/ },
  guard: { ours: ["core"], packages: /^@secretlint\/core(\/builtin)?$/ },
  bridge: { ours: ["core"], packages: /^(node:|rulesync$)/ },
  machine: { ours: ["core"], packages: /^(node:|zod$)/ },
  connectors: { ours: ["core", "bridge", "guard"], packages: /^(node:|yaml$|smol-toml$|fflate$)/ },
  stores: { ours: ["core", "guard", "machine"], packages: /^(node:|yaml$|zod$)/ },
  apply: { ours: ["core", "machine"], packages: /^(node:|zod$)/ },
  cli: { ours: ["core", "guard", "bridge", "machine", "connectors", "stores", "apply"], packages: /./ },
};

describe("claude-code-to-codex, R14: the package", () => {
  it("test_r14_each_folder_imports_only_what_it_may", async () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const entry of await readdir(join(root, "src"), { recursive: true })) {
      if (!entry.endsWith(".ts")) continue;
      const folder = entry.split("/")[0] ?? "";
      const source = await readFile(join(root, "src", entry), "utf8");
      for (const [, target = ""] of source.matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
        checked++;
        const rule = ALLOWED[folder];
        if (target.startsWith(".")) {
          const to = join(entry, "..", target).split("/")[0] ?? "";
          if (to !== folder && !rule?.ours.includes(to)) wrong.push(`${entry} -> ${target}`);
        } else if (!rule?.packages.test(target)) wrong.push(`${entry} -> ${target}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(20); // stubs import next to nothing
  });

  it("test_r14_runs_from_the_packed_package", async () => {
    // Built in a copy, with a made-up home and an npm cache of the project's own.
    const env = { ...process.env, HOME: await home(), npm_config_cache: join(root, "node_modules/.cache/npm") };
    const copy = await home();
    for (const name of ["src", "package.json", "tsconfig.json", "tsdown.config.ts", "NOTICE"]) await cp(join(root, name), join(copy, name), { recursive: true });
    await symlink(join(root, "node_modules"), join(copy, "node_modules"));
    const dir = await home({ "package.json": '{"name":"try-it","private":true}' });
    await run("npm", ["run", "build", "--silent"], { cwd: copy, env });
    const { stdout: packed } = await run("npm", ["pack", "--silent", "--pack-destination", dir], { cwd: copy, env });
    await run("npm", ["install", "--silent", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline", join(dir, packed.trim())], { cwd: dir, env });
    const { stdout } = await run(join(dir, "node_modules/.bin/hermitcrab"), ["--version"], { cwd: dir });
    expect(stdout.trim()).toBe("0.0.0");
    // The converter runs as a separate process, so its path has to be right in the built package too.
    const from = await home({ ".claude/rules/a.md": "Hello.\n" });
    await writeFile(join(dir, "try.mjs"), 'const { collectClaudeCode } = await import("./node_modules/hermitcrab/dist/connectors/claude-code/collect.js");\nconsole.log([...(await collectClaudeCode(process.argv[2])).files.keys()].join());\n');
    const { stdout: collected } = await run("node", [join(dir, "try.mjs"), from], { cwd: dir });
    expect(collected.trim()).toBe("rules/a.md");
  }, 180_000);
});
