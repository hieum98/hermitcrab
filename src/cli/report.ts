import type { Terminal } from "./run.ts";

/** What one step did, for the report at the end. */
export interface Part {
  lines: [name: string, text: string][];
  /** What only the user can do. */
  needs: string[];
}

/** One report for all steps. Returns whether something waits for the user. */
export function sayReport(terminal: Terminal, parts: Part[], hints: string[] = []): boolean {
  const lines = parts.flatMap((part) => part.lines);
  const needs = parts.flatMap((part) => part.needs);
  if (lines.length + needs.length === 0) return false;
  terminal.say([
    "\nReport",
    ...lines.map(([name, text]) => `  ${`${name}:`.padEnd(13)}${text}`),
    needs.length > 0 ? `  Needs you:\n${needs.map((need) => `    - ${need}`).join("\n")}` : `  ${"Needs you:".padEnd(13)}nothing`,
    ...hints.map((hint) => `  ${hint}`),
  ].join("\n"));
  return needs.length > 0;
}
