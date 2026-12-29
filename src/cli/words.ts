import type { Merged } from "../core/merge.ts";
import { shownPath } from "../core/paths.ts";
import type { Fact, Found, LeftOut, SetupEntry } from "../core/types.ts";

// How things are called and shown in the terminal.

/** A name or a command on one line, so that it can't pass for a line of Hermitcrab's own. */
export const oneLine = (text: string): string => text.replace(/[\r\n\u0085\u2028\u2029]+/g, " / ");

/** The thing a setup file belongs to. A skill is one thing, however many files it has. */
export const unitOf = (path: string): string => oneLine(unit(path));
function unit(path: string): string {
  const [folder = "", ...rest] = path.split("/");
  const name = rest.join("/").replace(/\.md$/, "");
  if (path === "rules/CLAUDE.md") return "CLAUDE.md";
  if (path === "mcp.jsonc") return "servers";
  if (folder === "servers") return `server ${rest.join("/")}`;
  if (folder === "skills") return `skill ${rest[0]}`;
  return `${{ rules: "rule", commands: "command", subagents: "subagent" }[folder] ?? folder} ${name}`;
}

/** One file, by the thing it belongs to. */
export const fileName = (path: string): string => (path.startsWith("skills/") && !path.endsWith("/SKILL.md") ? `${unitOf(path)}: ${oneLine(path.split("/").slice(2).join("/"))}` : unitOf(path));

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A fact on one line, with where it holds. */
export function factLine(fact: Pick<Fact, "text" | "under" | "scope"> | Found): string {
  const text = flat(fact);
  const where = fact.scope === "all" ? "" : ` (only in ${fact.scope.replace(/^project:/, "")})`;
  return `"${text.length > MOST_SIGNS ? `${text.slice(0, MOST_SIGNS)}…" (${text.length} characters in all` : `${text}"`}${text.length > MOST_SIGNS ? ")" : ""}${where}`;
}
const MOST_SIGNS = 300;
const flat = (fact: Pick<Fact, "text" | "under">): string => (fact.under ? `${fact.under}: ${fact.text}` : fact.text).replace(/\s+/g, " ").trim();

/** Two versions of a fact. In long ones, the part around the first difference. */
export function twoVersions(before: Pick<Fact, "text" | "under" | "scope">, after: Pick<Fact, "text" | "under" | "scope">): [string, string] {
  const [a, b] = [flat(before), flat(after)];
  if (a.length <= MOST_SIGNS && b.length <= MOST_SIGNS) return [factLine(before), factLine(after)];
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  const from = Math.max(0, same - 60);
  const cut = (text: string) => `"${from > 0 ? "…" : ""}${text.slice(from, from + MOST_SIGNS)}${text.length > from + MOST_SIGNS ? "…" : ""}"`;
  return [cut(a), cut(b)];
}

/** Two versions of one line. In long ones, the part around the first difference. */
export function around(a: string, b: string, most: number): [string, string] {
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  const from = Math.max(a.length, b.length) <= most ? 0 : Math.max(0, same - Math.floor(most / 4));
  const cut = (text: string) => `${from > 0 ? "…" : ""}${text.slice(from, from + most)}${text.length > from + most ? "…" : ""}`;
  return [cut(a), cut(b)];
}

const textOf = (entry: SetupEntry | null): string | null => {
  if (!entry) return "";
  if (entry.bytes.includes(0)) return null;
  return new TextDecoder().decode(entry.bytes);
};
const MOST_LINES = 20;

/** The lines that differ, each with - or + in front. Lines that stay the same are never shown. */
export function changedLines(before: SetupEntry | null, after: SetupEntry | null): string[] {
  const [a, b] = [textOf(before), textOf(after)];
  if (a === null || b === null) return ["(not a text file)"];
  const [x, y] = [lines(a), lines(b)];
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let end = 0;
  while (end < x.length - start && end < y.length - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  const out = middle(x.slice(start, x.length - end), y.slice(start, y.length - end)).filter((line) => line.length > 2);
  if (before && after && before.executable !== after.executable) out.push(after.executable ? "(can now be run)" : "(can no longer be run)");
  if (before && after && out.length === 0) out.push("(only spaces, empty lines or line ends differ)");
  return out.length > MOST_LINES + 1 ? [...out.slice(0, MOST_LINES), `… and ${out.length - MOST_LINES} more lines`] : out;
}

const lines = (text: string): string[] => (text === "" ? [] : text.replace(/\r?\n$/, "").split(/\r?\n/));

/** The longest run of shared lines stays, the rest is out or in. */
function middle(x: string[], y: string[]): string[] {
  if (x.length * y.length > 1_000_000) return [...x.map((line) => `- ${line}`), ...y.map((line) => `+ ${line}`)];
  const best = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  const at = (i: number, j: number) => best[i]?.[j] ?? 0;
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) (best[i] as Uint32Array)[j] = x[i] === y[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  const out: string[] = [];
  let [i, j] = [0, 0];
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) [i, j] = [i + 1, j + 1];
    else if (j >= y.length || (i < x.length && at(i + 1, j) >= at(i, j + 1))) out.push(`- ${x[i++]}`);
    else out.push(`+ ${y[j++]}`);
  }
  return out;
}

/** What to show for one changed file. */
export const describe = (item: Merged): string[] => [
  ...(item.path.startsWith("skills/") ? [`${oneLine(item.path.split("/").slice(2).join("/"))}:`] : []),
  ...(item.kind === "combined" ? ["Your store changed it too, in other lines. Both changes were combined:"] : []),
  ...changedLines(item.kind === "combined" ? item.here : item.store, item.result),
];

/** Each reason once. */
/** A path as the user would write it, also when the home folder is reached through a link. */
export const placeName = (path: string, { home, homes }: { home: string; homes?: string[] }): string => oneLine(shownPath(path, ...(homes ?? [home])));

export const reasons = (leftOut: LeftOut[]): string[] => [...new Set(leftOut.map(({ item, reason }) => `- ${oneLine(item)}: ${oneLine(reason)}`))];
