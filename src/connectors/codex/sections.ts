import { sha256 } from "../files.ts";

// Hermitcrab's part of a file it shares with the user stands between two comment lines.
// The end line also says what Hermitcrab wrote, as hashes, so an edit by anyone else shows.

const unix = (text: string) => text.replace(/\r\n/g, "\n");
const checksum = (text: string) => sha256(unix(text).trim()).slice(0, 12);

export interface Found {
  /** The file without Hermitcrab's part. */
  own: string;
  /** Where the part stood in `own`. */
  at: number;
  /** What Hermitcrab wrote, or null when there's no part. */
  part: string | null;
  edited: boolean;
}

function find(text: string, start: RegExp, end: RegExp): { before: string; part: string; after: string; note: string } | null {
  const first = start.exec(text);
  if (!first) return null;
  const from = first.index + first[0].length;
  const last = end.exec(text.slice(from));
  if (!last) return null;
  return {
    // Hermitcrab puts one empty line in front of its part.
    before: text.slice(0, first.index).replace(/(\r?\n)\r?\n$/, "$1"),
    part: text.slice(from, from + last.index),
    after: text.slice(from + last.index + last[0].length),
    note: last[1] ?? "",
  };
}

/** Puts lines into a file, in the kind of line end the file uses. */
function place(own: string, at: number, block: string): string {
  let before = own.slice(0, at);
  if (before && !before.endsWith("\n")) before += "\n";
  if (before.replace(/^\uFEFF/, "")) before += "\n";
  const all = before + block + own.slice(at);
  return own.includes("\r\n") ? unix(all).replace(/\n/g, "\r\n") : all;
}

// ---- Markdown: one part per name, kept or replaced as a whole.

const startLine = (name: string) => `<!-- hermitcrab:${name}:start -->`;

export function findPart(text: string, name: string): Found {
  const got = find(text, new RegExp(`^${startLine(name)}\\r?\\n`, "m"), new RegExp(`^<!-- hermitcrab:${name}:end ([0-9a-f]*) -->(?:\\r?\\n|$)`, "m"));
  // A start without its end: nobody can tell what's ours, so it counts as edited. Only for the part about the user,
  // because text the user wrote may hold a line like the start of the other one.
  const lostEnd = !got && name === "about" && new RegExp(`^${startLine(name)}\\r?$`, "m").test(text);
  if (!got) return { own: text, at: text.length, part: null, edited: lostEnd };
  return { own: got.before + got.after, at: got.before.length, part: unix(got.part).trim(), edited: checksum(got.part) !== got.note };
}

export function putPart(found: Found, name: string, part: string): string {
  if (!part) return found.own;
  return place(found.own, found.at, `${startLine(name)}\n${part}\n<!-- hermitcrab:${name}:end ${checksum(part)} -->\n`);
}

/** Text from the user can't contain a line that is exactly one of the marks. */
export const withoutMarks = (text: string): string => text.replace(/^<!-- hermitcrab:\w+:(?:start|end [0-9a-f]*) -->$\n?/gm, "");

// ---- config.toml: a part made of one block per server. Codex adds its own servers in between.

const TOML_START = /^# hermitcrab:start\r?\n/m;
const TOML_END = /^# hermitcrab:end(?: (\{.*\}))?(?:\r?\n|$)/m;

/** Takes out the blocks that are still as Hermitcrab wrote them: `part` holds those. Everything else is the user's. */
export function findServers(text: string): Found {
  const got = find(text, TOML_START, TOML_END);
  if (!got) return { own: text, at: text.length, part: null, edited: false };
  let wrote: Record<string, unknown> = {};
  try {
    wrote = JSON.parse(got.note) as Record<string, unknown>;
  } catch {
    // Without the note nothing counts as ours.
  }
  const isOurs = (block: { name: string; text: string }) => wrote[block.name] === checksum(block.text);
  const all = blocks(got.part);
  const kept = all.filter((block) => !isOurs(block)).map((block) => block.text).join("");
  const ours = all.filter(isOurs).map((block) => unix(block.text).trim()).join("\n\n");
  const own = kept.trim() ? `${got.before}${got.before && !/\n\r?\n$/.test(got.before) ? "\n" : ""}${kept.trimEnd()}\n${got.after}` : got.before + got.after;
  return { own, at: kept.trim() ? own.length - got.after.length : got.before.length, part: ours, edited: false };
}

export function putServers(found: Found, part: string): string {
  if (!part) return found.own;
  const note = Object.fromEntries(blocks(`${part}\n`).map((block) => [block.name, checksum(block.text)]));
  return place(found.own, found.at, `# hermitcrab:start\n${part}\n# hermitcrab:end ${JSON.stringify(note)}\n`);
}

/** Cuts TOML into blocks: each table under one server, with its sub-tables, or any other table. */
function blocks(text: string): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const header = /^\s*\[\s*(.+?)\s*\]\s*(?:#.*)?\r?$/.exec(line.trimEnd())?.[1];
    const server = header && /^mcp_servers\s*\.\s*("(?:[^"\\]|\\.)*"|'[^']*'|[\w-]+)/.exec(header)?.[1];
    const name = server ? `mcp_servers.${server.replace(/^["']|["']$/g, "")}` : header;
    const last = out.at(-1);
    if (name !== undefined && name !== last?.name) out.push({ name, text: line });
    else if (last) last.text += line;
    else out.push({ name: "", text: line });
  }
  return out;
}

/** The servers that Hermitcrab wrote, also when someone edited or removed one since. */
export function wroteServers(text: string): string[] {
  try {
    return Object.keys(JSON.parse(TOML_END.exec(text)?.[1] ?? "{}") as object).map((name) => name.replace(/^mcp_servers\./, ""));
  } catch {
    return [];
  }
}
