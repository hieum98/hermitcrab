import type { SetupEntry } from "./types.ts";

type Files = Map<string, SetupEntry>;

// All servers stand in one file. For comparing, each one counts by itself, as if it had a file of its own.

const FILE = "mcp.jsonc";
const FOLDER = "servers/";
const read = (files: Files): Record<string, unknown> | null => {
  const entry = files.get(FILE);
  if (!entry) return null;
  try {
    const servers = (JSON.parse(new TextDecoder().decode(entry.bytes)) as { mcpServers?: unknown }).mcpServers;
    return typeof servers === "object" && servers !== null ? (servers as Record<string, unknown>) : null;
  } catch {
    return null; // then it's compared as a whole
  }
};
const write = (value: unknown) => ({ bytes: new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`), executable: false });

export function splitServers(files: Files): Files {
  const servers = read(files);
  if (!servers) return files;
  const out = new Map(files);
  out.delete(FILE);
  for (const [name, server] of Object.entries(servers)) out.set(FOLDER + name, write(server));
  return out;
}

export function joinServers(files: Files): Files {
  const out: Files = new Map();
  const servers: [string, unknown][] = [];
  for (const [path, entry] of files) {
    if (path.startsWith(FOLDER)) servers.push([path.slice(FOLDER.length), JSON.parse(new TextDecoder().decode(entry.bytes))]);
    else out.set(path, entry);
  }
  if (servers.length > 0) out.set(FILE, write({ mcpServers: Object.fromEntries(servers.sort(([a], [b]) => (a < b ? -1 : 1))) }));
  return out;
}

export const isServer = (path: string): boolean => path.startsWith(FOLDER);

/** Two edits of one server, combined line by line, can be something that's no longer JSON. */
export function isWhole(bytes: Uint8Array): boolean {
  try {
    JSON.parse(new TextDecoder().decode(bytes));
    return true;
  } catch {
    return false;
  }
}
