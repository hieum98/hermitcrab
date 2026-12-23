import type { LeftOut, Setup, SetupEntry } from "../../core/types.ts";
import { decode, encode, firstWords, joinFrontmatter, splitFrontmatter } from "../files.ts";

/** Lines Claude Code runs before the model reads the text: !`git status`, or a ```! block. */
const SHELL = /!`[^`]+`|^\s*```!/m;
const SHELL_REASON = "Claude Code runs its shell lines by itself. Codex only reads them as text.";
const ALL_FILES = new Set(["**/*", "**", "*"]);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : []).map((v) => String(v).trim()).filter(Boolean);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Turns a setup into one that Codex can take, still in rulesync's layout, and lists what gets lost. */
export function fitForCodex(setup: Setup): { files: Map<string, SetupEntry>; leftOut: LeftOut[] } {
  const files = new Map<string, SetupEntry>();
  const leftOut: LeftOut[] = [];
  const text = (path: string, content: string) => files.set(path, { bytes: encode(content), executable: false });
  /** Settings only Claude Code knows are kept under this name by rulesync. */
  const lost = (item: string, data: Record<string, unknown>, known: string[] = []) => {
    const names = Object.keys(isObject(data.claudecode) ? data.claudecode : {}).filter((name) => !known.includes(name)).sort();
    if (names.length > 0) leftOut.push({ item, reason: `Codex has no match for these settings: ${names.join(", ")}.` });
  };

  for (const [path, entry] of [...setup.files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [folder = "", ...rest] = path.split("/");
    const name = rest.join("/").replace(/\.md$/, "");
    if (folder === "rules" && path.endsWith(".md")) {
      const { data, body } = splitFrontmatter(decode(entry.bytes));
      const globs = strings(data.globs).filter((glob) => !ALL_FILES.has(glob));
      if (globs.length === 0) {
        files.set(path, entry);
        continue;
      }
      const which = globs.map((glob) => `\`${glob}\``).join(", ");
      leftOut.push({ item: `rule ${name}`, reason: `In Claude Code it loads only for ${which}. Codex always loads it, so a line in front says which files it's for.` });
      text(path, joinFrontmatter({ root: false, targets: ["*"] }, `Applies only to files matching ${which}.\n${body}`));
    } else if (folder === "subagents") {
      const { data } = splitFrontmatter(decode(entry.bytes));
      lost(`subagent ${name}`, data, isObject(data.codexcli) && data.codexcli.model ? ["model"] : []);
      files.set(path, entry);
    } else if (folder === "skills") {
      if (rest.length === 2 && rest[1] === "SKILL.md") {
        const { data, body } = splitFrontmatter(decode(entry.bytes));
        lost(`skill ${rest[0]}`, data);
        if (SHELL.test(body)) leftOut.push({ item: `skill ${rest[0]}`, reason: SHELL_REASON });
      }
      files.set(path, entry);
    }
  }

  const taken = new Set([...files.keys()].filter((path) => path.startsWith("skills/")).map((path) => path.split("/")[1]));
  for (const [path, entry] of [...setup.files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!path.startsWith("commands/") || !path.endsWith(".md")) continue;
    const command = path.slice(9, -3);
    const name = command.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 64) || "command";
    if (taken.has(name)) {
      leftOut.push({ item: `command ${command}`, reason: "Commands become skills in Codex, and there's already a skill of the same name." });
      continue;
    }
    taken.add(name);
    const { data, body } = splitFrontmatter(decode(entry.bytes));
    lost(`command ${command}`, data);
    if (SHELL.test(body)) leftOut.push({ item: `command ${command}`, reason: SHELL_REASON });
    text(`skills/${name}/SKILL.md`, joinFrontmatter({ name, description: String(data.description || firstWords(body) || command), targets: ["*"] }, inWords(body, data)));
  }
  return { files, leftOut };
}

/** Codex doesn't fill in $ARGUMENTS, so words say what stands there. */
const inWords = (body: string, data: Record<string, unknown>): string => {
  const hint = isObject(data.claudecode) && data.claudecode["argument-hint"] !== undefined;
  // "$5" is only an argument in a command that takes some. Otherwise it's a price.
  const numbered = hint || /\$ARGUMENTS\b|\$1(?![\d.,]\d|\d)/.test(body);
  const words = body
    .replace(/\$ARGUMENTS\[(\d+)\]/g, (_, n: string) => `(part ${Number(n) + 1} of the text the user gave with this request)`)
    .replace(/\$ARGUMENTS\b/g, "(the text the user gave with this request)");
  return numbered ? words.replace(/\$([1-9])(?![\d.,]\d|\d)/g, (_, n: string) => `(part ${n} of the text the user gave with this request)`) : words;
};
