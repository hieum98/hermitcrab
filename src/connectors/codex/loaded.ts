import { readlink, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { parse } from "smol-toml";
import { findProgram, runProgram } from "../../bridge/program.ts";
import { withTempHome } from "../../bridge/temp-home.ts";
import { say } from "../../core/match.ts";
import { shownPath } from "../../core/paths.ts";
import type { Contents, LeftOut, Written } from "../../core/types.ts";
import { decode, readOrNull, sha256, splitFrontmatter } from "../files.ts";
import { readProjects } from "../claude-code/projects.ts";
import { findPart, wroteServers } from "./sections.ts";

/** What Codex's own program says it loaded, of what Hermitcrab wrote. */
export interface Loaded {
  rules: number;
  skills: number;
  servers: number;
  facts: number;
  /** What isn't loaded or can't work, and why. */
  problems: LeftOut[];
  /** Written, but Codex has no way to show it. */
  unseen: string[];
}

const SECONDS = 30;
const FAILED = "Codex stopped with an error or took too long, so nobody knows what it loaded. Start codex to see what it says.";
const UNKNOWN = "This version of Codex doesn't show what it loaded.";
type Shown = Record<string, unknown>;

/** Null when Codex isn't installed. A string says why it couldn't be asked. Starts no server and calls no model. */
export async function whatLoaded(home: string, env: NodeJS.ProcessEnv, contents: Pick<Contents, "setup" | "facts">, written: Written): Promise<Loaded | string | null> {
  const program = await findProgram("codex", env);
  if (!program) return null;
  const config = decode((await readOrNull(join(home, ".codex/config.toml"))) ?? new Uint8Array());
  try {
    parse(config.replace(/^\uFEFF/, ""));
  } catch {
    return "Codex can't start: there's a mistake in ~/.codex/config.toml.";
  }
  return withTempHome(async (empty) => {
    const ask = (args: string[]) => runProgram(program, args, { cwd: empty, env: { ...env, HOME: home }, seconds: SECONDS });
    const list = await ask(["mcp", "list", "--json"]);
    const servers = json(list);
    // Showing the prompt starts every server, the user's own too, unless each is switched off for this one time. Without the list nobody could.
    if (!Array.isArray(servers)) return list === null ? FAILED : UNKNOWN;
    const off = (servers as Shown[]).map((server) => `${JSON.stringify(String(server?.name))}={enabled=false}`).join(",");
    const prompt = await ask(["debug", "prompt-input", ...(off ? ["-c", `mcp_servers={${off}}`] : []), "hello"]);
    const items = json(prompt);
    if (!Array.isArray(items)) return prompt === null ? FAILED : UNKNOWN;
    const text = (items as { content?: { text?: unknown }[] }[]).flatMap((item) => (Array.isArray(item?.content) ? item.content : [])).map((part) => String(part?.text ?? "")).join("\n");
    return compare(home, env, contents, written, text, servers as Shown[], config);
  });
}

function json(text: string | null): unknown {
  try {
    return text === null ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

async function compare(home: string, env: NodeJS.ProcessEnv, contents: Pick<Contents, "setup" | "facts">, written: Written, text: string, servers: Shown[], config: string): Promise<Loaded> {
  const found: Loaded = { rules: 0, skills: 0, servers: 0, facts: 0, problems: [], unseen: [] };
  const problem = (item: string, reason: string) => void found.problems.push({ item, reason });
  const paths = Object.keys(written);
  const lines = new Set(text.split("\n").map((line) => line.trim()));

  // Skills, by the name in their own file.
  const listed = [...text.matchAll(/^- (.+)\(file: ([^)\n]*)\)\s*$/gm)].map(([, says = "", file = ""]) => ({ says, file }));
  let about = "";
  for (const folder of new Set(paths.filter((path) => path.startsWith(".agents/skills/")).map((path) => path.split("/")[2] ?? ""))) {
    const isAbout = /^about-(?:me|the-user|the-user-hermitcrab)$/.test(folder) && !contents.setup.has(`skills/${folder}/SKILL.md`) && !contents.setup.has(`commands/${folder}.md`);
    const main = await readOrNull(join(home, ".agents/skills", folder, "SKILL.md"));
    const name = main ? String(splitFrontmatter(decode(main)).data.name || folder) : folder;
    const lost: string[] = [];
    for (const path of paths.filter((p) => p.startsWith(`.agents/skills/${folder}/`))) if (main && !(await readOrNull(join(home, path)))) lost.push(path.split("/").slice(3).join("/"));
    if (lost.length > 0) problem(`skill ${folder}`, `${lost.join(", ")} ${lost.length === 1 ? "isn't" : "aren't"} there any more. To get ${lost.length === 1 ? "it" : "them"} back, delete the skill's folder and run: hermitcrab pull --to codex`);
    if (!main) problem(`skill ${folder}`, "It isn't there any more.");
    else if (!listed.some(({ says, file }) => says.startsWith(`${name}:`) && file.endsWith(`/${folder}/SKILL.md`))) problem(`skill ${folder}`, "Codex doesn't list it.");
    else if (isAbout) {
      // Codex opens these files when it needs them.
      for (const path of paths.filter((p) => p.startsWith(`.agents/skills/${folder}/`))) about += `\n${decode((await readOrNull(join(home, path))) ?? new Uint8Array())}`;
    } else found.skills++;
  }

  // The two parts in AGENTS.md: every line of them has to stand in what Codex reads.
  if (paths.includes(".codex/AGENTS.md")) {
    const agents = decode((await readOrNull(join(home, ".codex/AGENTS.md"))) ?? new Uint8Array());
    const isHidden = decode((await readOrNull(join(home, ".codex/AGENTS.override.md"))) ?? new Uint8Array()).trim() !== "";
    const [setup, block] = [findPart(agents, "setup"), findPart(agents, "about")];
    const missing = (part: string | null) => (part ?? "").split("\n").filter((line) => line.trim() && !lines.has(line.trim())).length;
    // Both sides as plain words: bullets are indented, and a fact may have several lines.
    const bodies = [...contents.setup].filter(([path]) => path.startsWith("rules/")).map(([, entry]) => splitFrontmatter(decode(entry.bytes)).body.split("\n").map((line) => line.trim()).filter(Boolean)).filter((body) => body.length > 0);
    if (isHidden) problem("AGENTS.md", "Codex skips it while ~/.codex/AGENTS.override.md is there. Move your own text from that file to AGENTS.md, then delete it.");
    else {
      const has = new Set((setup.part ?? "").split("\n").map((line) => line.trim()));
      if (bodies.length > 0 && !setup.part) problem("AGENTS.md", "Hermitcrab's part with your rules isn't there any more.");
      else if (missing(setup.part) > 0) problem("AGENTS.md", `Codex left out ${missing(setup.part)} lines of your rules.`);
      else found.rules = bodies.filter((body) => body.every((line) => has.has(line))).length;
      if (missing(block.part) > 0) problem("AGENTS.md", `Codex left out ${missing(block.part)} lines about you.`);
      else about += `\n${block.part ?? ""}`;
      if (setup.edited || block.edited) problem("AGENTS.md", "You edited Hermitcrab's part, so it isn't as your store has it. To get the new version, delete that part and run: hermitcrab pull --to codex");
    }
  }
  const words = flat(about);
  found.facts = contents.facts.filter((fact) => fact.status === "active" && words.includes(flat(say(fact)))).length;

  for (const name of wroteServers(config)) {
    const server = servers.find((s) => s.name === name);
    const how = (server?.transport ?? {}) as Shown;
    const needs = [...(Array.isArray(how.env_vars) ? how.env_vars : []), how.bearer_token_env_var, ...Object.values((how.env_http_headers ?? {}) as Shown)].filter((v): v is string => typeof v === "string");
    const unset = needs.filter((key) => !env[key]);
    if (!server) problem(`server ${name}`, "Codex doesn't list it.");
    else if (server.enabled === false) problem(`server ${name}`, "It's switched off in Codex's settings.");
    else if (typeof how.command === "string" && !(await findProgram(how.command, env))) problem(`server ${name}`, `Its program, ${how.command}, isn't on this computer.`);
    else if (unset.length > 0) problem(`server ${name}`, `It needs ${unset.join(" and ")}, which ${unset.length === 1 ? "isn't" : "aren't"} set here. The shell that starts Codex has to hold ${unset.length === 1 ? "it" : "them"}.`);
    else found.servers++;
  }

  for (const path of paths.filter((p) => p.startsWith(".codex/agents/"))) {
    const name = `subagent ${path.slice(14).replace(/\.toml$/, "")}`;
    if (await readOrNull(join(home, path))) found.unseen.push(name);
    else problem(name, "It isn't there any more.");
  }

  // A project's link that the user deleted, or put something in place of, is theirs.
  const { homes } = await readProjects(home);
  for (const path of paths.filter((p) => isAbsolute(p))) {
    const target = await readlink(path).catch(() => null);
    if (target === null || sha256(target) !== written[path]) continue;
    if (await stat(path).catch(() => null)) found.unseen.push(shownPath(path, ...homes));
    else problem(shownPath(path, ...homes), "This link leads to nothing, so Codex gets no instructions for that project. Delete it or mend it.");
  }
  return found;
}

const flat = (text: string) => text.replace(/\s+/g, " ").trim();
