import type { Contents, Fact, Fix, SetupEntry } from "./types.ts";

// A line that doesn't fit an AI is kept as it is in the store, with what that one AI gets in its place.

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
/** Null for a file that a change would damage. */
const decodeExactly = (bytes: Uint8Array): string | null => {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
};
export const factPlace = (id: string): string => `fact:${id}`;
export const keyOf = (fix: Pick<Fix, "place" | "line">): string => `${fix.place}\n${fix.line}`;

/** The numbers of the lines that stand in a code block, its fences included. A shorter or another fence inside doesn't end it. */
export function codeLines(lines: string[]): Set<number> {
  const inside = new Set<number>();
  let fence = "";
  for (const [n, raw] of lines.entries()) {
    const line = raw.trim();
    const mark = /^(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence || mark) inside.add(n);
    if (!fence) fence = mark ?? "";
    else if (mark && line === mark && mark.startsWith(fence)) fence = "";
  }
  return inside;
}

/** What stands in front of a list item, a quote or a heading. */
const SIGN = /^(?:[-*+]|\d+[.)]|>|#{1,6})\s+/;

/** The line as the AI gets it: the same indent, and the same sign in front unless the new words bring one. */
function replace(line: string, to: string): string {
  const indent = /^\s*/.exec(line)?.[0] ?? "";
  const sign = SIGN.exec(line.trim())?.[0] ?? "";
  const words = SIGN.test(to) ? to : `${sign}${to}`;
  const end = line.endsWith("\r") ? "\r" : "";
  return words.split(/\r?\n/).map((part, n) => `${indent}${n > 0 && sign ? " ".repeat(sign.length) : ""}${part.trimEnd()}${end}`).join("\n");
}

function fixText(text: string, fixes: Map<string, Fix>): string {
  const lines = text.split("\n");
  const inCode = codeLines(lines);
  // An example in a code block stays, unless the line stands nowhere else.
  const outside = new Set(lines.filter((_, n) => !inCode.has(n)).map((line) => line.trim()));
  return lines.map((line, n) => {
    const to = fixes.get(line.trim())?.to;
    return typeof to === "string" && !(inCode.has(n) && outside.has(line.trim())) ? replace(line, to) : line;
  }).join("\n");
}

/** The contents as one AI gets them. The store's own stay as they are. */
export function applyFixes(contents: Pick<Contents, "setup" | "facts" | "fixes">, ai: Fix["ai"]): { setup: Contents["setup"]; facts: Fact[] } {
  const byPlace = new Map<string, Map<string, Fix>>();
  for (const fix of contents.fixes ?? []) if (fix.ai === ai && fix.to !== null) byPlace.set(fix.place, (byPlace.get(fix.place) ?? new Map<string, Fix>()).set(fix.line, fix));
  if (byPlace.size === 0) return contents;
  const setup = new Map<string, SetupEntry>();
  for (const [path, entry] of contents.setup) {
    const fixes = byPlace.get(path);
    const own = fixes && decodeExactly(entry.bytes);
    if (!fixes || own === null || own === undefined) {
      setup.set(path, entry);
      continue;
    }
    let text = fixText(own, fixes);
    // A subagent's model stands at the top, under a name of Claude Code's. The new one goes under Codex's.
    const model = [...fixes.values()].find((fix) => path.startsWith("subagents/") && MODEL.test(fix.line))?.to;
    if (model) text = text.replace(/^claudecode:$/m, `codexcli:\n  ${model}\nclaudecode:`);
    setup.set(path, { ...entry, bytes: new TextEncoder().encode(text) });
  }
  return { setup, facts: contents.facts.map((fact) => {
    const fixes = byPlace.get(factPlace(fact.id));
    return fixes ? { ...fact, text: fixText(fact.text, fixes), ...(fact.under && { under: fixText(fact.under, fixes) }) } : fact;
  }) };
}

/** The line at the top of a subagent that names its model. */
export const MODEL = /^model:\s*\S/;

/** Fixes whose line still stands where it was. */
export function stillThere(contents: Pick<Contents, "setup" | "facts" | "fixes">): Fix[] {
  const lines = new Map<string, Set<string>>();
  const linesOf = (place: string): Set<string> => {
    const known = lines.get(place);
    if (known) return known;
    const entry = contents.setup.get(place);
    const fact = contents.facts.find((f) => factPlace(f.id) === place && f.status === "active");
    const made = new Set((entry ? decode(entry.bytes) : `${fact?.under ?? ""}\n${fact?.text ?? ""}`).split("\n").map((line) => line.trim()));
    lines.set(place, made);
    return made;
  };
  return (contents.fixes ?? []).filter((fix) => linesOf(fix.place).has(fix.line));
}
