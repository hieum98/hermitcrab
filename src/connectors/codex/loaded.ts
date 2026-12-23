import { join } from "node:path";
import { parse } from "smol-toml";
import { findProgram, runProgram } from "../../bridge/program.ts";
import { withTempHome } from "../../bridge/temp-home.ts";
import type { Contents, LeftOut, Written } from "../../core/types.ts";
import { decode, readOrNull, splitFrontmatter } from "../files.ts";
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
type Shown = Record<string, unknown>;

/** Null when Codex isn't installed. A string says why it couldn't be asked. Starts no server and calls no model. */
export async function whatLoaded(home: string, env: NodeJS.ProcessEnv, contents: Contents, written: Written): Promise<Loaded | string | null> {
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
    // Showing the prompt starts every server, the user's own too, unless each is switched off for this one time.
    const off = Array.isArray(servers) ? (servers as Shown[]).map((server) => `${JSON.stringify(String(server?.name))}={enabled=false}`).join(",") : "";
    const prompt = await ask(["debug", "prompt-input", ...(off ? ["-c", `mcp_servers={${off}}`] : []), "hello"]);
    const items = json(prompt);
    if (!Array.isArray(items) || !Array.isArray(servers)) return prompt === null || list === null ? "Codex stopped with an error, so nobody knows what it loaded. Start codex to see what it says." : "This version of Codex doesn't show what it loaded.";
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

async function compare(home: string, env: NodeJS.ProcessEnv, contents: Contents, written: Written, text: string, servers: Shown[], config: string): Promise<Loaded> {
  const found: Loaded = { rules: 0, skills: 0, servers: 0, facts: 0, problems: [], unseen: [] };
  const problem = (item: string, reason: string) => void found.problems.push({ item, reason });
  const paths = Object.keys(written);
  const lines = new Set(text.split("\n").map((line) => line.trim()));
  const rules = [...contents.setup.keys()].filter((path) => path.startsWith("rules/")).length;
  const facts = contents.facts.filter((fact) => fact.status === "active").length;

  // Skills, by the name in their own file.
  const listed = new Set([...text.matchAll(/^- ([^\n:]+)(?:: .*)?\(file: /gm)].map((match) => match[1]?.trim()));
  let hasAbout = true;
  for (const folder of new Set(paths.filter((path) => path.startsWith(".agents/skills/")).map((path) => path.split("/")[2] ?? ""))) {
    const isAbout = /^about-(?:me|the-user)/.test(folder) && !contents.setup.has(`skills/${folder}/SKILL.md`);
    const main = await readOrNull(join(home, ".agents/skills", folder, "SKILL.md"));
    const name = main ? String(splitFrontmatter(decode(main)).data.name || folder) : folder;
    if (main && listed.has(name)) found.skills += isAbout ? 0 : 1;
    else {
      problem(`skill ${folder}`, main ? "Codex doesn't list it." : "It isn't there any more.");
      if (isAbout) hasAbout = false;
    }
  }

  // The two parts in AGENTS.md: every line of them has to stand in what Codex reads.
  if (paths.includes(".codex/AGENTS.md")) {
    const agents = decode((await readOrNull(join(home, ".codex/AGENTS.md"))) ?? new Uint8Array());
    const isHidden = decode((await readOrNull(join(home, ".codex/AGENTS.override.md"))) ?? new Uint8Array()).trim() !== "";
    const [setup, about] = [findPart(agents, "setup").part, findPart(agents, "about").part];
    const missing = (part: string | null) => (part ?? "").split("\n").filter((line) => line.trim() && !lines.has(line.trim())).length;
    if (isHidden) problem("AGENTS.md", "Codex skips it while ~/.codex/AGENTS.override.md is there. Move your own text from that file to AGENTS.md, then delete it.");
    else {
      if (rules > 0 && !setup) problem("AGENTS.md", "Hermitcrab's part with your rules isn't there any more.");
      else if (missing(setup) > 0) problem("AGENTS.md", `Codex left out ${missing(setup)} lines of your rules.`);
      else found.rules = rules;
      if (about && missing(about) > 0) problem("AGENTS.md", `Codex left out ${missing(about)} lines about you.`);
      else if (hasAbout && (about || paths.some((path) => /^\.agents\/skills\/about-/.test(path)))) found.facts = facts;
    }
  }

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
  return found;
}
