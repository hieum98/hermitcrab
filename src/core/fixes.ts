import type { Contents, Fact, Fix, SetupEntry } from "./types.ts";

// A line that doesn't fit an AI is kept as it is in the store, with what that one AI gets in its place.

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
export const factPlace = (id: string): string => `fact:${id}`;
export const keyOf = (fix: Pick<Fix, "place" | "line">): string => `${fix.place}\n${fix.line}`;

/** What stands in front of a list item, a quote or a heading. */
const SIGN = /^(?:[-*+]|\d+[.)]|>|#{1,6})\s+/;

/** The line as the AI gets it: the same indent, and the same sign in front unless the new words bring one. */
function replace(line: string, to: string): string {
  const indent = /^\s*/.exec(line)?.[0] ?? "";
  const sign = SIGN.exec(line.trim())?.[0] ?? "";
  const words = SIGN.test(to) ? to : `${sign}${to}`;
  return words.split(/\r?\n/).map((part, n) => `${indent}${n > 0 && sign ? " ".repeat(sign.length) : ""}${part.trimEnd()}`).join("\n");
}

function fixText(text: string, fixes: Map<string, Fix>): string {
  return text.split("\n").map((line) => {
    const to = fixes.get(line.trim())?.to;
    return typeof to === "string" ? replace(line, to) : line;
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
    if (!fixes) {
      setup.set(path, entry);
      continue;
    }
    let text = fixText(decode(entry.bytes), fixes);
    // A subagent's model stands at the top, under a name of Claude Code's. The new one goes under Codex's.
    const model = [...fixes.values()].find((fix) => path.startsWith("subagents/") && MODEL.test(fix.line))?.to;
    if (model) text = text.replace(/^claudecode:$/m, `codexcli:\n  ${model}\nclaudecode:`);
    setup.set(path, { ...entry, bytes: new TextEncoder().encode(text) });
  }
  return { setup, facts: contents.facts.map((fact) => {
    const fixes = byPlace.get(factPlace(fact.id));
    return fixes ? { ...fact, text: fixText(fact.text, fixes) } : fact;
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
    const made = new Set((entry ? decode(entry.bytes) : (fact?.text ?? "")).split("\n").map((line) => line.trim()));
    lines.set(place, made);
    return made;
  };
  return (contents.fixes ?? []).filter((fix) => linesOf(fix.place).has(fix.line));
}
