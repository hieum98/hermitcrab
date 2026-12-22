import type { LeftOut, Setup, SetupEntry } from "../../core/types.ts";
import { decode, encode, firstWords, joinFrontmatter, splitFrontmatter } from "../files.ts";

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
      lost(`subagent ${name}`, splitFrontmatter(decode(entry.bytes)).data);
      files.set(path, entry);
    } else if (folder === "skills") {
      if (rest.length === 2 && rest[1] === "SKILL.md") lost(`skill ${rest[0]}`, splitFrontmatter(decode(entry.bytes)).data);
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
    if (/!`[^`]+`/.test(body)) leftOut.push({ item: `command ${command}`, reason: "Claude Code runs its shell lines by itself. Codex only reads them as text." });
    text(`skills/${name}/SKILL.md`, joinFrontmatter({ name, description: String(data.description || firstWords(body) || command), targets: ["*"] }, inWords(body)));
  }
  return { files, leftOut };
}

/** Codex doesn't fill in $ARGUMENTS, so words say what stands there. */
const inWords = (body: string): string =>
  body
    .replace(/\$ARGUMENTS\[(\d+)\]/g, (_, n: string) => `(part ${Number(n) + 1} of the text the user gave with this request)`)
    .replace(/\$ARGUMENTS\b/g, "(the text the user gave with this request)")
    .replace(/\$([1-9])\b/g, (_, n: string) => `(part ${n} of the text the user gave with this request)`);
