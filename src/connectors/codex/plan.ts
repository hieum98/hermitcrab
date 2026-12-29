import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse, stringify } from "smol-toml";
import { withTempHome } from "../../bridge/temp-home.ts";
import { runRulesync } from "../../bridge/rulesync.ts";
import type { Change, Fact, LeftOut, Plan, Setup, SetupEntry, Written } from "../../core/types.ts";
import { placesByName, readProjects } from "../claude-code/projects.ts";
import { decode, decodeExactly, encode, readOrNull, sha256, splitFrontmatter, writeTree } from "../files.ts";
import { writeAbout } from "./about.ts";
import { fitForCodex } from "./fit.ts";
import { findPart, findServers, putPart, putServers, withoutMarks } from "./sections.ts";
import { serversForCodex } from "./servers.ts";

const AGENTS = ".codex/AGENTS.md";
const CONFIG = ".codex/config.toml";
const SKILLS = ".agents/skills";
const SUBAGENTS = ".codex/agents";
/** Names for the skill about the user, the first free one counts. */
const ABOUT = ["about-me", "about-the-user"];

/** Above this many bytes of instructions, Codex shows a warning. It still reads this file whole. */
const WARNS = 32 * 1024;

/**
 * Works out what would change in Codex's files. Writes nothing outside a temporary folder.
 * Without `facts`, what Hermitcrab wrote about the user earlier stays as it is.
 */
export async function planCodex(setup: Setup, realHome: string, written: Written = {}, facts?: Fact[]): Promise<Plan> {
  const fitted = fitForCodex(setup);
  const { servers, leftOut: lostServers } = serversForCodex(setup);
  const leftOut = [...setup.leftOut, ...fitted.leftOut, ...lostServers];
  const { instructions, files } = await convert(fitted.files, leftOut);
  const unread = [...(setup.unread ?? [])];
  const theirs = await skillsInCodex(realHome);
  let block: string | undefined;
  const keep = () => void unread.push(...ABOUT.map((name) => `skills/${name}/`));
  const projects = await readProjects(realHome);
  if (facts && projects.isUnread && Object.keys(written).some((path) => ABOUT.some((name) => path.startsWith(`${SKILLS}/${name}/`)))) {
    keep();
    leftOut.push({ item: "what Codex knows about you", reason: "~/.claude.json couldn't be read, and it holds the folders of your projects. So this stays as it is in Codex." });
  } else if (facts) {
    // A skill of the user's own with this name, on either side, keeps it.
    const isFree = async (name: string) =>
      !files.has(`${SKILLS}/${name}/SKILL.md`) &&
      (Object.keys(written).some((path) => path.startsWith(`${SKILLS}/${name}/`)) || (!theirs.some((skill) => skill.name === name) && (await readdir(join(realHome, SKILLS, name)).catch(() => [])).length === 0));
    let name = "about-the-user-hermitcrab";
    for (const wish of [...ABOUT].reverse()) if (await isFree(wish)) name = wish;
    const canBlock = await canWriteBlock(realHome);
    const canSkill = !(await leadsToClaude(realHome, SKILLS));
    const about = writeAbout(facts, canSkill ? name : null, canBlock, placesByName(projects));
    if (canBlock) block = about.block;
    else if (about.files.size > 0) leftOut.push({ item: `~/${AGENTS}`, reason: `Nothing about you could be added here, so all of it is in the ${name} skill. Codex may not open that by itself.` });
    if (about.missing > 0) leftOut.push({ item: `${about.missing} ${about.missing === 1 ? "fact" : "facts"} about you`, reason: "The skill for them can't be written, because Codex's skills folder is a link to Claude Code's." });
    for (const [path, entry] of about.files) files.set(`${SKILLS}/${name}/${path}`, entry);
  } else keep();
  const changes = [
    ...(await planInstructions(realHome, instructions, block, unread, leftOut)),
    ...(await planServers(realHome, servers, unread, leftOut)),
    ...(await planOwnFiles(realHome, files, theirs, written, unread, leftOut)),
  ];
  return { target: "codex", changes: changes.sort((a, b) => (a.path < b.path ? -1 : 1)), leftOut };
}

interface Converted {
  instructions: string;
  files: Map<string, SetupEntry>;
}

/** The last conversion. While the user goes through the list, only the facts may change, and starting rulesync takes a second. */
let last: { key: string; got: Converted; leftOut: LeftOut[] } | undefined;

/** Has rulesync write Codex's files into an empty temporary home, and reads them back. */
async function convert(files: Map<string, SetupEntry>, leftOut: LeftOut[]): Promise<Converted> {
  if (files.size === 0) return { instructions: "", files: new Map() };
  const key = JSON.stringify([...files].map(([path, entry]) => [path, sha256(entry.bytes), entry.executable]));
  if (last?.key !== key) {
    const mine: LeftOut[] = [];
    last = { key, got: await convertAfresh(files, mine), leftOut: mine };
  }
  leftOut.push(...last.leftOut);
  return { instructions: last.got.instructions, files: new Map(last.got.files) };
}

function convertAfresh(files: Map<string, SetupEntry>, leftOut: LeftOut[]): Promise<Converted> {
  return withTempHome(async (temp) => {
    await writeTree(join(temp, ".rulesync"), files);
    await mkdir(join(temp, ".codex"), { recursive: true });
    await writeFile(join(temp, "rulesync.jsonc"), "{}");
    await runRulesync(temp, "generate");
    const out = new Map<string, SetupEntry>();
    for (const [path, entry] of files) {
      const [kind, name = "", ...rest] = path.split("/");
      if (kind === "skills" && rest.join("/") !== "SKILL.md") {
        out.set(`${SKILLS}/${name}/${rest.join("/")}`, entry); // needs no converting
        continue;
      }
      if (kind === "rules") continue;
      const to = kind === "skills" ? `${SKILLS}/${name}/SKILL.md` : `${SUBAGENTS}/${name.replace(/\.md$/, ".toml")}`;
      const bytes = await readOrNull(join(temp, to));
      if (bytes) out.set(to, { bytes, executable: false });
      else leftOut.push({ item: `${kind === "skills" ? "skill" : "subagent"} ${name.replace(/\.md$/, "")}`, reason: "The converter (rulesync) couldn't write it for Codex." });
    }
    const instructions = decode((await readOrNull(join(temp, AGENTS))) ?? new Uint8Array());
    return { instructions: instructions.replace(/^<!-- Generated by Rulesync -->\n/, "").replace(/\n?<!-- End of Rulesync -->\s*$/, ""), files: out };
  });
}

/** Reads a file the user shares with Hermitcrab. Null, with the reason listed, when it should be left alone. */
async function readShared(realHome: string, path: string, leftOut: LeftOut[]): Promise<{ bytes: Uint8Array | null; text: string } | null> {
  if (await leadsToClaude(realHome, path)) {
    leftOut.push({ item: `~/${path}`, reason: "This is a link to Claude Code's own files, so Codex already reads them and nothing was added." });
    return null;
  }
  const bytes = await readOrNull(join(realHome, path));
  const text = decodeExactly(bytes ?? new Uint8Array());
  if (text === null) {
    leftOut.push({ item: `~/${path}`, reason: "This file isn't in UTF-8. Writing to it could damage your text, so it was left alone." });
    return null;
  }
  return { bytes, text };
}

/** Whether the part about the user in AGENTS.md can be written: not behind a link, not damaged, not edited by the user. */
async function canWriteBlock(realHome: string): Promise<boolean> {
  const text = decodeExactly((await readOrNull(join(realHome, AGENTS))) ?? new Uint8Array());
  // The user made CLAUDE.md a link to this file later: the part stands there already, so its facts needn't move to the skill.
  if (await leadsToClaude(realHome, AGENTS)) return text !== null && findPart(text, "about").part !== null;
  return text !== null && !findPart(text, "about").edited;
}

/** Whether a path, or the nearest folder above it that exists, is really one of Claude Code's: inside ~/.claude, or the file its CLAUDE.md leads to. */
async function leadsToClaude(realHome: string, path: string): Promise<boolean> {
  const theirs = await claudePlaces(realHome);
  for (let at = join(realHome, path); at.length > realHome.length; at = dirname(at)) {
    const real = await realpath(at).catch(() => null);
    if (real) return theirs.some((place) => real === place || real.startsWith(place + sep));
  }
  return false;
}

/** ~/.claude itself, and the file its CLAUDE.md leads to when that's a link. */
async function claudePlaces(realHome: string): Promise<string[]> {
  const root = join(realHome, ".claude");
  return (await Promise.all([root, join(root, "CLAUDE.md")].map((path) => realpath(path).catch(() => null)))).filter((path) => path !== null);
}

function sharedFile(path: string, before: { bytes: Uint8Array | null; text: string }, after: string, why: string, runs: string[] = []): Change[] {
  if (after === before.text) return [];
  const action = before.bytes === null ? "create" : after === "" ? "delete" : "update";
  return [{ path, action, before: before.bytes ? sha256(before.bytes) : null, after: action === "delete" ? null : encode(after), executable: false, why, runs, shared: true }];
}

/** AGENTS.md holds the user's own text and two parts of Hermitcrab's: the setup, and what's known about the user. */
async function planInstructions(realHome: string, instructions: string, block: string | undefined, unread: string[], leftOut: LeftOut[]): Promise<Change[]> {
  const before = await readShared(realHome, AGENTS, leftOut);
  if (!before) return [];
  let after = before.text;
  const put = (name: string, part: string) => {
    const now = findPart(after, name);
    if (now.edited) leftOut.push({ item: `~/${AGENTS}`, reason: "You edited Hermitcrab's part since the last run, so it stays as you left it. To get the new version, delete that part and run this again." });
    else if (now.part !== part) after = putPart(now, name, part);
  };
  if (findPart(after, "setup").part && unread.some((path) => path.startsWith("rules/"))) {
    leftOut.push({ item: `~/${AGENTS}`, reason: "Some of your instructions couldn't be read this time, so the ones in Codex stay as they are." });
  } else put("setup", withoutMarks(instructions).trim());
  // Without a new block, one that was edited or lost its end mark still has to be told.
  if (block !== undefined || findPart(after, "about").edited) put("about", block?.trim() ?? "");

  const changes = sharedFile(AGENTS, before, after, "Your instructions and rules, and what's known about you. Your own text in this file stays.");
  if (after && decode((await readOrNull(join(realHome, ".codex/AGENTS.override.md"))) ?? new Uint8Array()).trim()) {
    leftOut.push({ item: "~/.codex/AGENTS.override.md", reason: "While this file is there, Codex reads it and skips AGENTS.md, so your instructions won't show." });
  }
  const size = encode(after).length;
  if (size > WARNS) leftOut.push({ item: `~/${AGENTS}`, reason: `It would be ${Math.ceil(size / 1024)} KB. Codex reads all of it, but warns above 32 KB, and long instructions leave less room for the work itself.` });
  return changes;
}

async function planServers(realHome: string, servers: Record<string, Record<string, unknown>>, unread: string[], leftOut: LeftOut[]): Promise<Change[]> {
  const before = await readShared(realHome, CONFIG, leftOut);
  if (!before) return [];
  const now = findServers(before.text);
  if (unread.includes("mcp.jsonc")) return [];
  const stop = (reason: string): Change[] => {
    if (Object.keys(servers).length > 0 || now.part) leftOut.push({ item: `~/${CONFIG}`, reason });
    return [];
  };
  let own: Record<string, unknown>;
  try {
    own = (parse(now.own.replace(/^\uFEFF/, "")).mcp_servers ?? {}) as Record<string, unknown>;
  } catch {
    return stop("Codex's settings file has a mistake in it, so it wasn't touched. Fix it, then run this again.");
  }
  const mine: Record<string, Record<string, unknown>> = {};
  for (const [name, server] of Object.entries(servers)) {
    const theirs = own[name];
    if (theirs === undefined) mine[name] = server;
    else if (!isDeepStrictEqual({ ...(theirs as object) }, server)) leftOut.push({ item: `server ${name}`, reason: "Codex already has a server of this name with other settings, so the one in Codex stays." });
  }
  const part = Object.keys(mine).length > 0 ? stringify({ mcp_servers: mine }).trim() : "";
  if (part === (now.part ?? "")) return [];
  const after = putServers(now, part);
  try {
    parse(after.replace(/^\uFEFF/, ""));
  } catch {
    return stop("Your servers are written on one line there, and nothing can be added to that safely.");
  }
  const runs = Object.values(mine).map((s) => (s.command ? [s.command, ...((s.args as string[] | undefined) ?? [])].join(" ") : `(connect to ${String(s.url)})`));
  return sharedFile(CONFIG, before, after, "Your MCP servers. Your own settings and comments stay.", runs);
}

/** Names of the skills Codex already has, with the folder each stands in. Codex still reads the older folder too. */
interface SkillInCodex {
  name: string;
  folder: string;
}
async function skillsInCodex(realHome: string): Promise<SkillInCodex[]> {
  const found: SkillInCodex[] = [];
  for (const root of [SKILLS, ".codex/skills"]) {
    for (const folder of await readdir(join(realHome, root)).catch(() => [])) {
      const main = await readOrNull(join(realHome, root, folder, "SKILL.md")).catch(() => null);
      if (main) found.push({ name: String(splitFrontmatter(decode(main)).data.name || folder), folder: `${root}/${folder}` });
    }
  }
  return found;
}

const readEntry = async (path: string): Promise<SetupEntry | null> => {
  const info = await stat(path).catch(() => null);
  return info?.isFile() ? { bytes: await readFile(path), executable: (info.mode & 0o111) !== 0 } : null;
};

/** Skills and subagents: whole files that belong either to Hermitcrab or to the user. */
async function planOwnFiles(realHome: string, wanted: Map<string, SetupEntry>, theirs: SkillInCodex[], written: Written, unread: string[], leftOut: LeftOut[]): Promise<Change[]> {
  const units = new Map<string, Map<string, SetupEntry | null>>(); // null: no longer wanted
  const unitOf = (path: string) => path.split("/").slice(0, 3).join("/");
  const add = (path: string, entry: SetupEntry | null) => units.set(unitOf(path), (units.get(unitOf(path)) ?? new Map<string, SetupEntry | null>()).set(path, entry));
  for (const [path, entry] of wanted) add(path, entry);
  for (const path of Object.keys(written)) if ((path.startsWith(`${SKILLS}/`) || path.startsWith(`${SUBAGENTS}/`)) && !wanted.has(path)) add(path, null);

  const changes: Change[] = [];
  const linked: Record<string, boolean> = {};
  for (const root of [SKILLS, SUBAGENTS]) {
    linked[root] = await leadsToClaude(realHome, root);
    if (linked[root] && [...units.keys()].some((unit) => unit.startsWith(root))) leftOut.push({ item: `~/${root}`, reason: "This is a link to Claude Code's own files, so Codex already reads them and nothing was added." });
  }

  for (const [unit, files] of units) {
    const isSkill = unit.startsWith(SKILLS);
    if (linked[isSkill ? SKILLS : SUBAGENTS]) continue;
    const name = (unit.split("/")[2] ?? "").replace(/\.toml$/, "");
    const kind = isSkill ? "skill" : "subagent";
    const item = `${kind} ${name}`;
    const now = new Map(await Promise.all([...files.keys()].map(async (path) => [path, await readEntry(join(realHome, path))] as const)));
    const sameBytes = (path: string) => {
      const [a, b] = [now.get(path), files.get(path)];
      return a && b ? sha256(a.bytes) === sha256(b.bytes) : !a && !b;
    };
    const same = (path: string) => sameBytes(path) && (!files.get(path) || now.get(path)?.executable === files.get(path)?.executable);
    if ([...files.keys()].every(same)) continue;

    if (![...files.keys()].some((path) => written[path])) {
      const main = files.get(`${unit}/SKILL.md`);
      const declared = main ? String(splitFrontmatter(decode(main.bytes)).data.name || name) : name;
      const there = isSkill ? theirs.some((skill) => skill.name === declared || skill.folder === unit) || (await readdir(join(realHome, unit)).catch(() => [])).length > 0 : now.get(unit) !== null;
      if (there) {
        leftOut.push({ item, reason: `Codex already has a ${kind} of this name, so the one in Codex stays.` });
        continue;
      }
    }
    // Gone from the setup, or only unreadable this time? Commands become skills, so they count too.
    const source = isSkill ? [`skills/${name}/`, `commands/${name}.md`] : [`subagents/${name}.md`];
    const wasMissed = unread.some((path) => source.includes(path) || (path.endsWith("/") && source.some((s) => s.startsWith(path))) || (path.startsWith("commands/") && isSkill && ![...files.values()].some(Boolean)));
    if (wasMissed && [...files.values()].some((entry) => entry === null)) continue;

    const edited = [...now].some(([path, entry]) => !sameBytes(path) && (written[path] ? !entry || sha256(entry.bytes) !== written[path] : entry !== null));
    if (edited) {
      leftOut.push({ item, reason: "You edited or removed it in Codex since the last run, so it stays as it is there." });
      continue;
    }
    for (const [path, entry] of files) {
      if (same(path)) continue;
      const current = now.get(path);
      changes.push({
        path,
        action: entry === null ? "delete" : current ? "update" : "create",
        before: current ? sha256(current.bytes) : null,
        after: entry?.bytes ?? null,
        executable: entry?.executable ?? false,
        why: entry === null ? `The ${item} is gone from your setup.` : `The ${item}.`,
        runs: entry?.executable ? [path] : [],
      });
    }
  }
  return changes;
}
