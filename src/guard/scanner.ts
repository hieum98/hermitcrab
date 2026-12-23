import { lintSource } from "@secretlint/core";
import { builtinRules } from "@secretlint/core/builtin";
import { hideKeys, lineWithKey, noteHoldsKey, noteLinesWithKey, PRIVATE_KEY } from "./keys.ts";

// Secretlint knows many services' keys by their shape. Our own rules know what people write around a password.

/** Left out: the rule that lets a comment in the file switch the others off, and two that need settings of their own. */
const LEFT_OUT = /-(?:filter-comments|pattern|nuntiq)$/;
const config = { rules: builtinRules.filter((rule) => !LEFT_OUT.test(rule.meta.id)).map((rule) => ({ id: rule.meta.id, rule })) };

/** Lines, counted from 1, where Secretlint sees a key. Examples like "glpat-xxxx" don't count. */
export async function scanForKeys(text: string): Promise<number[]> {
  const { messages } = await lintSource({
    source: { filePath: "text", content: text, ext: "", contentType: "text" },
    options: { config, maskSecrets: true, noPhysicFilePath: true },
  });
  const real = messages.filter(({ range }) => !/x{4,}["'`)\]]?$/i.test(text.slice(range[0], range[1])));
  return [...new Set(real.map(({ range }) => text.slice(0, range[0]).split("\n").length))].sort((a, b) => a - b);
}

/** The first line that looks like it holds a key, by our own rules or by Secretlint's. */
export async function keyLine(text: string): Promise<number | null> {
  return lineWithKey(text) ?? (await scanForKeys(text))[0] ?? null;
}

/** The same for a line of memory. */
export const noteWithKey = async (text: string): Promise<boolean> => noteHoldsKey(text) || (await scanForKeys(text)).length > 0;

/** A text without its keys: ones we know by their form go, and a line where Secretlint sees one goes as a whole. `strict` is for text on its way to an AI. */
export async function takeOutKeys(text: string, strict = false): Promise<string> {
  const lines = hideKeys(text.replace(PRIVATE_KEY, GONE)).split("\n");
  for (const n of [...(await scanForKeys(lines.join("\n"))), ...(strict ? noteLinesWithKey(lines.join("\n")) : [])]) lines[n - 1] = GONE;
  return lines.join("\n");
}
const GONE = "(left out, it looks like a key)";
