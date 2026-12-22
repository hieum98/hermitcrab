import type { KeyRef, LeftOut } from "../../core/types.ts";
import { commandHoldsKey } from "../../guard/keys.ts";
import { scanForKeys } from "../../guard/scanner.ts";

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(isObject(value) ? value : {}).filter(([, v]) => ["string", "number", "boolean"].includes(typeof v)).map(([k, v]) => [k, String(v)]));
const variable = (text: string) => text.toUpperCase().replace(/[^A-Z0-9_]+/g, "_").replace(/^(?=\d)/, "_");

const KNOWN = new Set(["type", "command", "args", "env", "url", "headers"]);

/**
 * Takes the MCP servers out of ~/.claude.json. Every env and header value is treated as a key:
 * only a name for it comes back, like ${GITHUB_TOKEN}.
 */
export async function nameKeys(raw: unknown): Promise<{ servers: Record<string, Json>; keys: KeyRef[]; leftOut: LeftOut[]; held: string[] }> {
  const held: string[] = []; // can't be read this time, which isn't the same as removed
  const servers: Record<string, Json> = {};
  const keys: KeyRef[] = [];
  const leftOut: LeftOut[] = [];
  const taken = new Map<string, string>(); // name -> value, kept in memory only

  const reference = (wanted: string, value: string, usedBy: string): string => {
    const existing = /^\$\{([A-Za-z_]\w*)\}$/.exec(value)?.[1];
    let name = existing ?? wanted;
    if (existing) taken.set(existing, value);
    else for (let n = 2; taken.has(name) && taken.get(name) !== value; n++) name = `${wanted}_${n}`;
    taken.set(name, value);
    if (!keys.some((k) => k.name === name && k.usedBy === usedBy)) keys.push({ name, usedBy });
    return `\${${name}}`;
  };

  for (const [name, server] of Object.entries(isObject(raw) ? raw : {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const item = `server ${name}`;
    if (!isObject(server) || (typeof server.command !== "string" && typeof server.url !== "string")) {
      held.push(name);
      leftOut.push({ item, reason: "It has no command and no address." });
      continue;
    }
    const args = Array.isArray(server.args) ? server.args.map(String) : [];
    if (commandHoldsKey([String(server.command ?? ""), ...args]) || commandHoldsKey([String(server.url ?? "")]) || (await scanForKeys([server.command, ...args, server.url].join("\n"))).length > 0) {
      held.push(name);
      leftOut.push({ item, reason: "Its command or address looks like it holds a key. Move the key to an environment variable, then run this again." });
      continue;
    }
    const clean: Json = {};
    for (const field of ["type", "command", "url"]) if (typeof server[field] === "string") clean[field] = server[field];
    if (args.length > 0) clean.args = args;
    const env = Object.entries(strings(server.env)).map(([key, value]) => [key, reference(variable(key) === key ? key : variable(key), value, name)]);
    if (env.length > 0) clean.env = Object.fromEntries(env);
    const headers = Object.entries(strings(server.headers)).map(([key, value]) => {
      const bearer = /^(Bearer\s+)(.+)$/i.exec(value);
      const ref = reference(variable(`${name}_${key}`), bearer?.[2] ?? value, name);
      return [key, bearer ? `Bearer ${ref}` : ref];
    });
    if (headers.length > 0) clean.headers = Object.fromEntries(headers);
    servers[name] = clean;
    const extra = Object.keys(server).filter((key) => !KNOWN.has(key)).sort();
    if (extra.length > 0) leftOut.push({ item, reason: `These settings weren't moved: ${extra.join(", ")}.` });
  }
  return { servers, keys: keys.sort((a, b) => (`${a.name} ${a.usedBy}` < `${b.name} ${b.usedBy}` ? -1 : 1)), leftOut, held };
}
