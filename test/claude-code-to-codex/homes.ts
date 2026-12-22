import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, readlink, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll } from "vitest";
import type { Plan, Written } from "../../src/core/types.ts";

export type Tree = Record<string, string | { link: string } | { run: string }>;

// Every test file gets its own temporary folder, and no test can reach the real home by accident.
export const REAL_HOME = process.env.HOME ?? "";
const root = realpathSync(mkdtempSync(join(tmpdir(), "madeup-")));
process.env.TMPDIR = join(root, "tmp");
mkdirSync(process.env.TMPDIR);
process.env.HOME = join(root, "no-home-here");
afterAll(() => rm(root, { recursive: true, force: true }));

/** A made-up home folder. */
export async function home(tree: Tree = {}): Promise<string> {
  const dir = await mkdtemp(join(root, "home-"));
  await fill(dir, tree);
  return dir;
}

export async function fill(dir: string, tree: Tree): Promise<void> {
  for (const [path, value] of Object.entries(tree)) {
    const file = join(dir, path);
    await mkdir(dirname(file), { recursive: true });
    if (typeof value === "string") await writeFile(file, value);
    else if ("link" in value) await symlink(value.link, file);
    else {
      await writeFile(file, value.run);
      await chmod(file, 0o755);
    }
  }
}

/** Every path under a folder with a hash of what's there. */
export async function snapshot(dir: string, prefix = ""): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of (await readdir(join(dir, prefix))).sort()) {
    const path = join(prefix, name);
    const info = await lstat(join(dir, path));
    if (info.isDirectory()) Object.assign(out, await snapshot(dir, path));
    else if (info.isSymbolicLink()) out[path] = `link ${await readlink(join(dir, path))}`;
    else out[path] = `${info.mode & 0o111 ? "x" : "-"} ${sha(await readFile(join(dir, path)))}`;
  }
  return out;
}

export const sha = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
export const text = (bytes: Uint8Array | null | undefined): string => new TextDecoder().decode(bytes ?? new Uint8Array());
export const leftovers = async (): Promise<string[]> => (await readdir(tmpdir())).filter((n) => n.startsWith("hermitcrab-"));

/** What a later milestone's apply step will do, in its simplest form. */
export async function applyPlan(plan: Plan, dir: string, written: Written = {}): Promise<Written> {
  const next = { ...written };
  for (const change of plan.changes) {
    const file = join(dir, change.path);
    if (change.after === null) {
      await rm(file);
      delete next[change.path];
      continue;
    }
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, change.after);
    if (change.executable) await chmod(file, 0o755);
    next[change.path] = sha(change.after);
  }
  return next;
}

/** Made-up key values. Joined at run time so no scanner takes them for real ones. */
export const KEY = ["ghp", "MADEUPmadeup0123456789MADEUPmadeup0123"].join("_");
export const KEY2 = ["sk", "proj", "MADEUP9876543210madeupMADEUP987654"].join("-");

export const ordinary: Tree = {
  ".claude/CLAUDE.md": "# Working style\nGive the reason first. Ask claude to keep it short.\n\n## Testing\nRun the type checker before the tests.\n",
  ".claude/rules/git.md": "Prefer small commits.\n",
  ".claude/skills/review/SKILL.md": "---\nname: review\ndescription: Review a diff\n---\nLook at the diff, then run scripts/run.sh\n",
  ".claude/skills/review/scripts/run.sh": { run: "#!/bin/sh\necho reviewed\n" },
  ".claude/commands/fix.md": "---\ndescription: Fix an issue\n---\nFix issue $ARGUMENTS and explain why.\n",
  ".claude/agents/tester.md": "---\nname: tester\ndescription: Runs the tests\n---\nYou run the tests.\n",
  ".claude.json": JSON.stringify({ mcpServers: { files: { command: "npx", args: ["-y", "files-mcp"] } } }),
};

export const codexHome: Tree = {
  ".codex/AGENTS.md": "# My own notes\nAlways answer in French.\n",
  ".codex/config.toml": '# chosen after a long test\nmodel = "gpt-6"\n\n[mcp_servers.mine]\ncommand = "my-server" # do not touch\n',
  ".agents/skills/mine/SKILL.md": "---\nname: mine\ndescription: My own skill\n---\nMine.\n",
};
