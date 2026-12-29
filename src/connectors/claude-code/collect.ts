import { lstat, mkdir, readdir, realpath, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { withTempHome } from "../../bridge/temp-home.ts";
import { runRulesync } from "../../bridge/rulesync.ts";
import type { Setup, SetupEntry, Written } from "../../core/types.ts";
import { ABOUT_MARK, decode, decodeExactly, encode, firstWords, joinFrontmatter, readOrNull, readTree, sha256, splitFrontmatter, withoutOurs, writeTree } from "../files.ts";
import { ACCOUNT, accountFolders, listElsewhere } from "./elsewhere.ts";
import { inlineImports } from "./imports.ts";
import { nameKeys } from "./mcp-keys.ts";

const NOT_TEXT = "It couldn't be read as text, so nothing about it was changed.";

/**
 * Reads a Claude Code setup into one tree, in rulesync's layout. Changes nothing.
 * `written` lists what Hermitcrab wrote on this computer. Links can lead there, and it's never the user's own setup.
 */
export async function collectClaudeCode(realHome: string, written: Written = {}): Promise<Setup> {
  const ours = await writtenHere(realHome, written);
  const claude = join(realHome, ".claude");
  const setup: Setup = { files: new Map(), keys: [], leftOut: [] };
  const { files, leftOut } = setup;
  const unread: string[] = [];
  const staged = new Map<string, SetupEntry>();
  // Where each staged file should turn up afterwards, so that nothing the converter drops goes unnoticed.
  const expected = new Map<string, string>();
  const stage = (item: string, from: string, to: string, text: string) => {
    staged.set(from, { bytes: encode(text), executable: false });
    expected.set(to, item);
  };
  const missed = (item: string, path: string, reason: string) => {
    leftOut.push({ item, reason });
    unread.push(path);
  };
  const list = (folder: string) => markdown(claude, folder, (path, reason) => missed(`~/.claude/${path}`, path.replace(/^agents/, "subagents"), reason));
  const clean = (bytes: Uint8Array) => {
    const text = decodeExactly(bytes)?.replace(/^\uFEFF/, "");
    return text === undefined ? null : withoutOurs(text).text;
  };

  // Instructions, with the files they pull in. A rule that CLAUDE.md pulls in already arrived.
  const arrived = new Set<string>();
  const wroteEarlier: string[] = [];
  const rules = await list("rules");
  for (const path of ["CLAUDE.md", ...rules]) {
    const full = join(claude, path);
    const real = await realpath(full).catch(() => null);
    if (!real) {
      if (await isLink(full)) missed(`~/.claude/${path}`, `rules/${path}`, "This link points to nothing.");
      continue;
    }
    if (arrived.has(real)) continue;
    const item = path === "CLAUDE.md" ? path : `rule ${path.slice(6, -3)}`;
    // rulesync calls the main file rules/CLAUDE.md, so a rule of that name needs another one.
    const to = path === "CLAUDE.md" ? "rules/CLAUDE.md" : path === "rules/CLAUDE.md" ? "rules/CLAUDE-rule.md" : path;
    const got = await inlineImports(full, realHome, arrived).catch(() => null);
    if (!got) {
      missed(item, to, NOT_TEXT);
      continue;
    }
    leftOut.push(...got.leftOut);
    if (got.unread) unread.push(to);
    wroteEarlier.push(...(got.ours ?? []));
    if (path === "CLAUDE.md") {
      stage(item, ".claude/CLAUDE.md", to, got.text);
      continue;
    }
    const { data, body } = splitFrontmatter(got.text);
    if (typeof data.paths === "string") data.paths = splitGlobs(data.paths);
    stage(item, `.claude/${to}`, to, joinFrontmatter(data, body));
  }

  // A link to Codex's AGENTS.md can mean that Codex now has the only copy. Then what's there has to stay.
  const collected = new Set([...staged.values()].flatMap((entry) => decode(entry.bytes).split("\n").map((line) => line.trim())));
  const onlyInCodex = wroteEarlier.flatMap((part) => part.split(/\r?\n/)).filter((line) => line.trim() && !line.startsWith("Applies only to files matching ") && !collected.has(line.trim()));
  if (onlyInCodex.length > 0) {
    staged.delete(".claude/CLAUDE.md");
    expected.delete("rules/CLAUDE.md");
    missed("~/.claude/CLAUDE.md", "rules/CLAUDE.md", "It leads to Codex's AGENTS.md, and some of your instructions now stand only there. They stay as they are.");
  }

  for (const path of [...(await list("commands")), ...(await list("agents"))]) {
    if (ours.has(await realpath(join(claude, path)))) {
      unread.push(path.replace(/^agents/, "subagents")); // it leads to Codex's copy, which may be the only one
      continue;
    }
    const isAgent = path.startsWith("agents/");
    const item = isAgent ? `subagent ${path.slice(7, -3)}` : `command ${path.slice(9, -3)}`;
    // Folders of subagents only sort them. The converter and Codex have none.
    const to = isAgent ? `subagents/${path.slice(7).replaceAll("/", "-")}` : path;
    if (expected.has(to)) {
      missed(item, to, "Another subagent has the same name once folders are left out.");
      continue;
    }
    const text = clean((await readOrNull(join(claude, path))) ?? new Uint8Array());
    const { data, body } = splitFrontmatter(text ?? "");
    if (text === null) missed(item, to, NOT_TEXT);
    else if (!isAgent) stage(item, `.claude/${path}`, to, joinFrontmatter(data, body));
    else if (data.name && data.description) stage(item, `.claude/agents/${to.slice(10)}`, to, joinFrontmatter({ ...data, name: String(data.name), description: String(data.description) }, body));
    else missed(item, to, "It has no name or no description, so Claude Code doesn't use it either.");
  }

  const skills = await folders(join(claude, "skills"), (name) => missed(`skill ${name}`, `skills/${name}/`, "This link points to nothing."));
  if (!skills) missed("skills", "skills/", "The skills folder couldn't be read.");
  for (const name of skills ?? []) {
    const fromAccount = name === ACCOUNT ? await accountFolders(realHome) : { names: [], isOwn: true };
    if (fromAccount.names.length > 0 && !fromAccount.isOwn) continue;
    const item = `skill ${name}`;
    const found = await readTree(join(claude, "skills", name), item, leftOut, () => unread.push(`skills/${name}/`));
    for (const path of found.keys()) if (fromAccount.names.includes(path.split("/")[0] ?? "")) found.delete(path);
    const main = found.get("SKILL.md");
    if (main && decode(main.bytes).includes(ABOUT_MARK)) continue;
    if (main && ours.has(await realpath(join(claude, "skills", name, "SKILL.md")))) {
      unread.push(`skills/${name}/`); // it leads to Codex's copy, which may be the only one
      for (const path of found.keys()) if (!ours.has(await realpath(join(claude, "skills", name, path)))) {
        leftOut.push({ item, reason: "This is Codex's own copy, reached by a link, and it was edited. Edits there aren't collected." });
        break;
      }
      continue;
    }
    const text = main && clean(main.bytes);
    if (typeof text !== "string") {
      missed(item, `skills/${name}/`, main ? NOT_TEXT : "It has no SKILL.md, so Claude Code doesn't use it either.");
      continue;
    }
    // Claude Code fills these two in when they're missing. rulesync skips the skill instead.
    const { data, body } = splitFrontmatter(text);
    stage(item, `.claude/skills/${name}/SKILL.md`, `skills/${name}/SKILL.md`, joinFrontmatter({ ...data, name: String(data.name || name), description: String(data.description || firstWords(body) || name) }, body));
    // The other files need no converting, so they don't pass through it.
    for (const [path, file] of found) {
      if (path === "SKILL.md") continue;
      const holdsOurs = decode(file.bytes).includes("<!-- hermitcrab:") && clean(file.bytes) !== null;
      files.set(`skills/${name}/${path}`, holdsOurs ? { ...file, bytes: encode(clean(file.bytes) ?? "") } : file);
    }
  }

  // Only the servers are taken from ~/.claude.json: that file also holds account details and history.
  const account = await json(join(realHome, ".claude.json"), "~/.claude.json", (item, reason) => missed(item, "mcp.jsonc", reason));
  const named = await nameKeys(account?.mcpServers);
  leftOut.push(...named.leftOut);
  unread.push(...named.held.map((name) => `servers/${name}`));
  setup.keys = named.keys;
  if (Object.keys(named.servers).length > 0) stage("servers", ".claude.json", "mcp.jsonc", JSON.stringify({ mcpServers: named.servers }));
  if (Object.values(record(account?.projects)).some((project) => size(record(project).mcpServers) > 0)) {
    leftOut.push({ item: "servers set up for one project", reason: "Only servers that work in every project are moved." });
  }

  const settings = await json(join(claude, "settings.json"), "~/.claude/settings.json", (item, reason) => leftOut.push({ item, reason }));
  if (size(settings?.hooks) > 0) leftOut.push({ item: "hooks", reason: "Hooks run commands by themselves, so they aren't moved." });
  if (size(settings?.permissions) > 0) leftOut.push({ item: "permissions", reason: "What an AI may do is for you to set in Codex, so permissions aren't moved." });
  const others = Object.keys(settings ?? {}).filter((name) => !["hooks", "permissions", "$schema"].includes(name)).sort();
  if (others.length > 0) leftOut.push({ item: "settings.json", reason: `These settings are for Claude Code only: ${others.join(", ")}.` });
  leftOut.push(...(await listElsewhere(realHome, settings ?? {})));

  if (staged.size > 0) {
    const converted = await withTempHome(async (temp) => {
      await writeTree(temp, staged);
      await mkdir(join(temp, ".rulesync"), { recursive: true });
      await writeFile(join(temp, "rulesync.jsonc"), "{}");
      await runRulesync(temp, "collect");
      return readTree(join(temp, ".rulesync"), "setup", leftOut);
    });
    for (const [path, item] of expected) {
      const entry = converted.get(path);
      if (entry) files.set(path, entry);
      else missed(item, path, "The converter (rulesync) couldn't read it.");
    }
  }
  if (unread.length > 0) setup.unread = unread;
  setup.files = new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)));
  return setup;
}

/** Where the files that Hermitcrab wrote really stand, as long as they are still as it wrote them. */
async function writtenHere(realHome: string, written: Written): Promise<Set<string>> {
  const found = new Set<string>();
  for (const [path, hash] of Object.entries(written)) {
    const bytes = await readOrNull(join(realHome, path));
    if (bytes && sha256(bytes) === hash) found.add(await realpath(join(realHome, path)));
  }
  return found;
}

const record = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});
const size = (value: unknown): number => Object.keys(record(value)).length;

/** Splits "a, b" but not the comma in "*.{ts,tsx}". */
const splitGlobs = (text: string): string[] => (text.match(/(?:\{[^}]*\}|[^,{])+/g) ?? []).map((glob) => glob.trim()).filter(Boolean);

async function json(path: string, item: string, missed: (item: string, reason: string) => void): Promise<Record<string, unknown> | null> {
  const bytes = await readOrNull(path);
  if (!bytes) return null;
  try {
    return record(JSON.parse(decode(bytes)));
  } catch {
    missed(item, "The file isn't valid JSON, so nothing was read from it."); // without quoting the file
    return null;
  }
}

/** Folders directly inside a folder, links to folders included, hidden ones not. Null when the folder itself can't be read. */
async function folders(path: string, broken: (name: string) => void): Promise<string[] | null> {
  const names = await namesIn(path);
  if (!names) return null;
  const found: string[] = [];
  for (const name of names) {
    if (name.startsWith(".")) continue;
    const info = await stat(join(path, name)).catch(() => null);
    if (info?.isDirectory()) found.push(name);
    else if (!info) broken(name);
  }
  return found;
}

const isLink = (path: string) => lstat(path).then((info) => info.isSymbolicLink(), () => false);

async function namesIn(path: string): Promise<string[] | null> {
  try {
    return (await readdir(path)).sort();
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? [] : null;
  }
}

/** Markdown files in a folder and below it. A link back to a folder above is skipped. */
async function markdown(root: string, folder: string, missed: (path: string, reason: string) => void, parents: string[] = []): Promise<string[]> {
  const found: string[] = [];
  const real = await realpath(join(root, folder)).catch(() => "");
  if (parents.includes(real)) return found;
  const names = await namesIn(join(root, folder));
  if (!names) missed(`${folder}/`, "This folder couldn't be read.");
  for (const name of names ?? []) {
    const path = `${folder}/${name}`;
    const info = await stat(join(root, path)).catch(() => null);
    if (info?.isDirectory()) found.push(...(await markdown(root, path, missed, [...parents, real])));
    else if (name.endsWith(".md") && info?.isFile()) found.push(path);
    else if (name.endsWith(".md")) missed(path, "This link points to nothing.");
  }
  return found;
}
