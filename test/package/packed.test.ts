import { execFile, spawn } from "node:child_process";
import { cp, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { machine, PORT, withMemory } from "../helpers/cli.ts";
import { codexHome, home, ordinary } from "../helpers/homes.ts";
import { whatCodexSees } from "../helpers/real-codex.ts";

const run = promisify(execFile);
const root = new URL("../..", import.meta.url).pathname;

it("test_r29_the_packed_program_ports_a_home_in_a_real_terminal", async () => {
  const build = { ...process.env, HOME: await home(), npm_config_cache: join(root, "node_modules/.cache/npm") };
  const copy = await home();
  for (const name of ["src", "package.json", "tsconfig.json", "tsdown.config.ts", "NOTICE"]) await cp(join(root, name), join(copy, name), { recursive: true });
  await symlink(join(root, "node_modules"), join(copy, "node_modules"));
  const at = await home({ "package.json": '{"name":"try-it","private":true}' });
  await run("npm", ["run", "build", "--silent"], { cwd: copy, env: build });
  const { stdout: packed } = await run("npm", ["pack", "--silent", "--pack-destination", at], { cwd: copy, env: build });
  await run("npm", ["install", "--silent", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline", join(at, packed.trim())], { cwd: at, env: build });

  const dir = await withMemory({ ...ordinary, ...codexHome }, "Prefers tabs");
  const env = { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR, HOME: dir, HERMITCRAB_HOME: machine(dir), TERM: "dumb" };
  const out = await new Promise<string>((resolve) => {
    const child = spawn("script", ["-qefc", `${join(at, "node_modules/.bin/hermitcrab")} ${PORT}`, "/dev/null"], { env, cwd: dir });
    const keys = ["y"];
    let text = "";
    let answered = 0;
    child.stdout.on("data", (data: Buffer) => {
      text += data.toString();
      while ((text.match(/^> /gm) ?? []).length > answered) child.stdin.write(`${keys[answered++] ?? "\u0003"}\n`);
    });
    child.on("close", (code) => resolve(`${text}\nexit ${code}`));
  });
  expect(out).toMatch(/exit 0$/);
  expect(await readFile(join(dir, ".codex/AGENTS.md"), "utf8")).toContain("Always answer in French.");
  const seen = await whatCodexSees(dir);
  for (const wanted of ["Always answer in French.", "Prefer small commits.", "Prefers tabs", "review"]) expect(seen).toContain(wanted);
}, 180_000);
