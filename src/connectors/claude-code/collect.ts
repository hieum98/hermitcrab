import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withTempHome } from "../../bridge/temp-home.ts";
import { runRulesync } from "../../bridge/rulesync.ts";
import type { KeyRef, LeftOut, Setup, SetupEntry } from "../../core/types.ts";
import { decode, encode, firstWords, joinFrontmatter, readOrNull, readTree, splitFrontmatter, writeTree } from "../files.ts";
import { inlineImports } from "./imports.ts";
import { nameKeys } from "./mcp-keys.ts";

/** Reads a Claude Code setup into one tree, in rulesync's layout. Changes nothing. */
export async function collectClaudeCode(realHome: string): Promise<Setup> {
  const leftOut: LeftOut[] = [];
  const staged = new Map<string, SetupEntry>();
  const claude = join(realHome, ".claude");
  const add = (path: string, text: string) => staged.set(path, { bytes: encode(text), executable: false });

  // Where each staged file should turn up afterwards, so that nothing the converter drops goes unnoticed.
  const expected = new Map<string, string>();
  const put = (item: string, from: string, to: string, data: Record<string, unknown>, body: string) => {
    add(`.claude/${from}`, joinFrontmatter(data, body));
    expected.set(to, item);
  };

  // Instructions, with the files they pull in.
  const main = (await markdown(claude, "", leftOut)).filter((path) => path === "CLAUDE.md");
  for (const path of [...main, ...(await markdown(claude, "rules", leftOut))]) {
    const got = await inlineImports(join(claude, path), realHome);
    leftOut.push(...got.leftOut);
    if (path === "CLAUDE.md") {
      add(".claude/CLAUDE.md", got.text);
      expected.set("rules/CLAUDE.md", "CLAUDE.md");
      continue;
    }
    // rulesync calls the main file rules/CLAUDE.md, so a rule of that name needs another one.
    const to = path === "rules/CLAUDE.md" ? "rules/CLAUDE-rule.md" : path;
    const { data, body } = splitFrontmatter(got.text);
    put(`rule ${path.slice(6, -3)}`, to, to, data, body);
  }

  for (const path of await markdown(claude, "commands", leftOut)) {
    const { data, body } = splitFrontmatter(await read(join(claude, path)));
    put(`command ${path.slice(9, -3)}`, path, path, data, body);
  }

  for (const path of await markdown(claude, "agents", leftOut)) {
    const { data, body } = splitFrontmatter(await read(join(claude, path)));
    const item = `subagent ${path.slice(7, -3)}`;
    if (data.name && data.description) put(item, path, path.replace(/^agents/, "subagents"), { ...data, name: String(data.name), description: String(data.description) }, body);
    else leftOut.push({ item, reason: "It has no name or no description, so Claude Code doesn't use it either." });
  }

  for (const name of await folders(join(claude, "skills"))) {
    const files = await readTree(join(claude, "skills", name), `skill ${name}`, leftOut);
    const entry = files.get("SKILL.md");
    if (!entry) {
      leftOut.push({ item: `skill ${name}`, reason: "It has no SKILL.md, so Claude Code doesn't use it either." });
      continue;
    }
    for (const [path, file] of files) staged.set(`.claude/skills/${name}/${path}`, file);
    // Claude Code fills these two in when they're missing. rulesync skips the skill instead.
    const { data, body } = splitFrontmatter(decode(entry.bytes));
    put(`skill ${name}`, `skills/${name}/SKILL.md`, `skills/${name}/SKILL.md`, { ...data, name: String(data.name || name), description: String(data.description || firstWords(body) || name) }, body);
  }

  const keys = await stageServers(realHome, add, leftOut);
  await listSettings(claude, leftOut);
  if (staged.size === 0) return { files: new Map(), keys, leftOut };

  return withTempHome(async (temp) => {
    await writeTree(temp, staged);
    await mkdir(join(temp, ".rulesync"), { recursive: true });
    await writeFile(join(temp, "rulesync.jsonc"), "{}");
    await runRulesync(temp, "collect");
    const files = await readTree(join(temp, ".rulesync"), "setup", leftOut);
    if (!staged.has(".claude.json")) files.delete("mcp.jsonc"); // rulesync writes an empty one
    for (const [path, item] of expected) if (!files.has(path)) leftOut.push({ item, reason: "The converter (rulesync) couldn't read it." });
    return { files, keys, leftOut };
  });
}

const read = async (path: string) => decode((await readOrNull(path)) ?? new Uint8Array());

/** Only `mcpServers` is taken from ~/.claude.json: that file also holds account details and history. */
async function stageServers(realHome: string, add: (path: string, text: string) => void, leftOut: LeftOut[]): Promise<KeyRef[]> {
  const account = await json(join(realHome, ".claude.json"), "~/.claude.json", leftOut);
  const named = nameKeys(account?.mcpServers);
  leftOut.push(...named.leftOut);
  if (Object.keys(named.servers).length > 0) add(".claude.json", JSON.stringify({ mcpServers: named.servers }));
  return named.keys;
}

async function listSettings(claude: string, leftOut: LeftOut[]): Promise<void> {
  const settings = await json(join(claude, "settings.json"), "~/.claude/settings.json", leftOut);
  const count = (value: unknown) => (typeof value === "object" && value !== null ? Object.keys(value).length : 0);
  if (count(settings?.hooks) > 0) leftOut.push({ item: "hooks", reason: "Hooks run commands by themselves, so they aren't moved." });
  if (count(settings?.permissions) > 0) leftOut.push({ item: "permissions", reason: "What an AI may do is for you to set in Codex, so permissions aren't moved." });
}

async function json(path: string, item: string, leftOut: LeftOut[]): Promise<Record<string, unknown> | null> {
  const bytes = await readOrNull(path);
  if (!bytes) return null;
  try {
    const data: unknown = JSON.parse(decode(bytes).replace(/^\uFEFF/, ""));
    if (typeof data === "object" && data !== null) return data as Record<string, unknown>;
  } catch {
    // Reported below, without quoting the file.
  }
  leftOut.push({ item, reason: "The file isn't valid JSON, so nothing was read from it." });
  return null;
}

/** Folders directly inside a folder, links to folders included. */
async function folders(path: string): Promise<string[]> {
  const names = (await readdir(path).catch(() => [])).sort();
  const kinds = await Promise.all(names.map((name) => stat(join(path, name)).then((s) => s.isDirectory(), () => false)));
  return names.filter((_, i) => kinds[i]);
}

/** Markdown files in a folder and below it. An empty `folder` means only the files directly in `root`. */
async function markdown(root: string, folder: string, leftOut: LeftOut[], depth = 0): Promise<string[]> {
  const found: string[] = [];
  for (const name of (await readdir(join(root, folder)).catch(() => [])).sort()) {
    const path = folder ? `${folder}/${name}` : name;
    const info = await stat(join(root, path)).catch(() => null);
    if (info?.isDirectory() && folder && depth < 8) found.push(...(await markdown(root, path, leftOut, depth + 1)));
    else if (!name.endsWith(".md")) continue;
    else if (info?.isFile()) found.push(path);
    else if (!info) leftOut.push({ item: `~/.claude/${path}`, reason: "This link points to nothing." });
  }
  return found;
}
