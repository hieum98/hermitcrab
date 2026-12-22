import type { LeftOut, Setup } from "../../core/types.ts";
import { decode } from "../files.ts";

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const strings = (value: unknown): Record<string, string> => (isObject(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, String(v)])) : {});
const variable = (text: string) => /^\$\{([A-Za-z_]\w*)\}$/.exec(text)?.[1];

/** Reads servers out of mcp.jsonc and keeps those that Codex can run, in Codex's own words. */
export function serversForCodex(setup: Setup): { servers: Record<string, Json>; leftOut: LeftOut[] } {
  const servers: Record<string, Json> = {};
  const leftOut: LeftOut[] = [];
  const entry = setup.files.get("mcp.jsonc");
  const all: unknown = entry ? (JSON.parse(decode(entry.bytes)) as Json).mcpServers : {};
  for (const [name, server] of Object.entries(isObject(all) ? all : {}).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const got = isObject(server) ? convert(server) : { reason: "It can't be read." };
    if ("reason" in got) leftOut.push({ item: `server ${name}`, reason: got.reason });
    else servers[name] = got.server;
  }
  return { servers, leftOut };
}

function convert(server: Json): { server: Json } | { reason: string } {
  const type = server.type ?? (server.command ? "stdio" : "http");
  if (type === "sse") return { reason: "It uses SSE, an older kind of connection that Codex doesn't have." };
  if (!["stdio", "http", "streamable-http"].includes(String(type))) return { reason: `It uses a kind of connection that Codex doesn't have (${String(type)}).` };
  const args = Array.isArray(server.args) ? server.args.map(String) : [];
  if ([server.command, server.url, ...args].some((v) => typeof v === "string" && /\$\{[^}]+\}/.test(v))) {
    return { reason: "Its command or address uses a ${NAME}. Claude Code fills that in, and Codex doesn't." };
  }
  if (typeof server.command === "string") {
    const env = Object.entries(strings(server.env));
    // Codex passes a variable on under its own name only.
    const renamed = env.filter(([key, value]) => variable(value) !== key).map(([key, value]) => `${key} from ${variable(value) ?? "another value"}`);
    if (renamed.length > 0) return { reason: `Codex can't pass a variable on under another name (${renamed.join(", ")}).` };
    return { server: { command: server.command, ...(args.length > 0 && { args }), ...(env.length > 0 && { env_vars: env.map(([key]) => key) }) } };
  }
  const out: Json = { url: String(server.url) };
  const named: Record<string, string> = {};
  for (const [header, value] of Object.entries(strings(server.headers))) {
    const bearer = header.toLowerCase() === "authorization" ? variable(value.replace(/^Bearer\s+/i, "")) : undefined;
    const plain = variable(value);
    if (bearer && /^Bearer\s/i.test(value)) out.bearer_token_env_var = bearer;
    else if (plain) named[header] = plain;
    else return { reason: `Codex can't fill in its ${header} header.` };
  }
  if (Object.keys(named).length > 0) out.env_http_headers = named;
  return { server: out };
}
