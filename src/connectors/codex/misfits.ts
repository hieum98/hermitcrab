import type { Contents } from "../../core/types.ts";
import { codeLines, factPlace } from "../../core/fixes.ts";
import { decode, splitFrontmatter } from "../files.ts";
import { pickModels, type Model } from "./models.ts";

/** A line that Codex can't follow as it's written. */
export interface Misfit {
  /** A path in the setup, or "fact:<id>". */
  place: string;
  /** The whole line, without the spaces around it. */
  line: string;
  why: string;
  /** What Codex could get instead, the best first. */
  fixes: { label: string; to: string }[];
  /** Whether the user can write a fix of their own. */
  canWrite: boolean;
  /** Codex found it, not a fixed rule. */
  byCodex?: true;
}

const FAMILY = "sonnet|opus|haiku|fable";
const VERSION = String.raw`(?:[ -]\d+(?:[.-]\d+)*)?`;
/** A Claude model, in a place where a poem or a piece of music can't be meant. */
const MODELS = [
  new RegExp(String.raw`\bclaude-(${FAMILY})[\w.-]*\w`, "gi"),
  new RegExp(String.raw`\bclaude (${FAMILY})\b${VERSION}`, "gi"),
  new RegExp(String.raw`\bclaude[ -]\d[\d.-]*[ -](${FAMILY})\b(?:-(?:\d{8}|latest)\b)?`, "gi"),
  new RegExp(String.raw`\b(${FAMILY}) \d(?:\.\d+)?\b(?! ?\d)`, "gi"),
  new RegExp(String.raw`\b(${FAMILY})(?=(?:[ -](?:based|powered))? (?:sub-?agents?|agents?|models?|helpers?|workers?)\b)`, "gi"),
  new RegExp(String.raw`(?<=\bmodel(?: is|:|=)? ?["'\x60]?)(${FAMILY})\b`, "gi"),
  new RegExp(String.raw`(?<=\b(?:use|using|via|with|switch to|to|by|through|on|let|ask|have|prefer) )(${FAMILY})\b(?! (?:poems?|poetry|dei)\b)`, "gi"),
  new RegExp(String.raw`(?<=^(?:(?:[-*+]|\d+[.)]) )?)(${FAMILY})\b(?= (?:handles?|does|can|should|must|is for|will|reads?|writes?|reviews?|searches|runs?)\b)`, "gi"),
  // With a capital inside a sentence, it's the name of the model.
  /(?<=[a-z,;:] )(?<!\b(?:an?|the|magnum|my|this|his|her|their) )(Sonnet|Opus|Haiku|Fable)\b(?! (?:poems?|poetry|Dei)\b)/g,
];
/** Opus is a sound format too, and all three are works of art. Then only a name with "claude", or with an agent or a model beside it, counts. */
const ART = /\b(?:audio|codecs?|ogg|kbps|bitrate|movements?|symphon\w+|sonatas?|concertos?|poems?|poet\w*|syllables?|verses?)\b/i;
const SURE = MODELS.filter((find) => /claude|agents|model/.test(find.source));
/** A program's own model is that program's business. */
const PROGRAM = /\b(?:API|SDK|endpoint|pricing)\b/;

type Swap = { find: RegExp; to: string | null; why: string };
const tool = (name: string, to: string | null, what = `\`${name}\``): Swap => ({ find: new RegExp(String.raw`(?:\bthe )?(?:\x60${name}\x60|\b${name}\b)(?: tool\b)?`, "g"), to, why: `${what} is a tool of Claude Code. Codex doesn't have it.` });
const TOOLS: Swap[] = [
  tool("WebSearch", "web search"), tool("WebFetch", "web search"), tool("TodoWrite", "a written plan"), tool("MultiEdit", "`apply_patch`"), tool("AskUserQuestion", "the `request_user_input_async` tool"),
  { find: /\bthe `?(?:Task|Agent)`? tool\b/g, to: "the `spawn_agent` tool", why: "The tool that starts a helper has another name in Codex." },
  ...["ExitPlanMode", "EnterPlanMode", "NotebookEdit", "BashOutput", "KillShell", "SlashCommand", "TaskCreate", "TaskUpdate", "TaskList", "ToolSearch"].map((name) => tool(name, null)),
];
const COMMANDS: Record<string, string | null> = { memory: "/memories", plugin: "/plugins", cost: "/usage", context: "/status", rewind: null, "add-dir": null, "output-style": null };
const COMMAND = new RegExp(String.raw`(?<=\b(?:run|use|type|with|via|call|check|do) (?:the )?\x60?)\/(${Object.keys(COMMANDS).join("|")})(?![\w/.-])`, "gi");

/** Finds lines that name something only Claude Code has. Uses no AI. `models` is null when nobody knows what Codex has. */
export function findMisfits(contents: Pick<Contents, "setup" | "facts">, models: Model[] | null, hasClaude: boolean): Misfit[] {
  const found = new Map<string, Misfit>();
  const paths = pathsFor(contents.setup);
  const look = (place: string, text: string) => {
    const lines = text.split("\n");
    const inCode = codeLines(lines);
    for (const [n, raw] of lines.entries()) {
      const line = raw.trim();
      if (!line || inCode.has(n) || found.has(`${place}\n${line}`)) continue;
      const misfit = judge(line, models, hasClaude, paths);
      if (misfit) found.set(`${place}\n${line}`, { place, line, canWrite: true, ...misfit });
    }
  };
  for (const [path, entry] of contents.setup) {
    if (!path.endsWith(".md")) continue;
    const { data, body } = splitFrontmatter(decode(entry.bytes));
    if (path.startsWith("subagents/")) {
      const model = (data.claudecode as { model?: unknown } | undefined)?.model;
      const name = new RegExp(`(${FAMILY})`, "i").exec(String(model ?? ""))?.[1];
      const line = `model: ${String(model)}`;
      if (name) found.set(`${path}\n${line}`, { place: path, line, canWrite: false, why: "Codex doesn't have this model. Without a fix, this helper uses the model you talk to.", fixes: choices(name, models).map((to) => ({ label: `use ${to}`, to: `model: ${to}` })) });
    }
    // What it says about itself decides when Codex picks it. It stands in YAML, where a user's own line could break the file.
    const told = /^description: ([^\s"'|>&*!%@`{[][^\n]*)$/m.exec(decode(entry.bytes).replace(/\r/g, ""));
    const misfit = told?.[1] && !path.startsWith("rules/") ? judge(told[1], models, hasClaude, paths) : null;
    if (told && misfit) found.set(`${path}\n${told[0].trim()}`, { place: path, line: told[0].trim(), why: misfit.why, canWrite: false, fixes: misfit.fixes.map(({ label, to }) => ({ label, to: `description: ${JSON.stringify(to)}` })) });
    look(path, body);
  }
  for (const fact of contents.facts) if (fact.status === "active") look(factPlace(fact.id), `${fact.under ?? ""}\n${fact.text}`);
  return [...found.values()];
}

type Span = [from: number, to: number];
/** Pairs each opening sign with the first closing one of its kind after it. Goes over a line once, however long it is. */
function pairUp(opens: RegExpExecArray[], closes: RegExpExecArray[]): Span[] {
  const waiting = Map.groupBy(closes.toReversed(), (sign) => sign[0]);
  const spans: Span[] = [];
  let end = 0;
  for (const { index, 0: sign } of opens) {
    if (index < end) continue;
    const left = waiting.get(sign) ?? [];
    while ((left.at(-1)?.index ?? Infinity) <= index) left.pop();
    const close = left.at(-1);
    if (!close) continue;
    end = close.index + sign.length;
    spans.push([index, end]);
  }
  return spans;
}
/** The code spans of a line, with their backticks: as many at the end as at the start. */
function codeSpans(line: string): Span[] {
  const runs = [...line.matchAll(/`+/g)];
  return pairUp(runs, runs);
}
/** What stands between quotation marks. The sign for inches and the one in "it's" follow a letter or a number, so they open nothing. */
const quotes = (line: string): Span[] => [
  ...pairUp([...line.matchAll(/(?<![\p{L}\p{N}])["'](?=\S)/gu)], [...line.matchAll(/(?<=\S)["'](?![\p{L}\p{N}])/gu)]),
  ...[...line.matchAll(/\u201c[^\u201c\u201d]*\u201d|\u2018[^\u2018]*?\u2019(?!\p{L})/gu)].map((match): Span => [match.index, match.index + match[0].length]),
];
/** Whether a part of a line stands inside one of these, and isn't all of it. */
const isInside = (spans: Span[], from: number, to: number) => spans.some(([a, b]) => a < to && from < b && !(from <= a && b <= to));
/** New words for a part of a line. Inside a code span its backticks stay, and the new words bring none. */
const inPlace = (code: Span[], at: number, match: string, to: string) =>
  isInside(code, at, at + match.length) ? `${/^`*/.exec(match)?.[0] ?? ""}${to.replaceAll("`", "")}${/`*$/.exec(match)?.[0] ?? ""}` : to;

/** Codex's models that come closest to one of Claude's. */
function choices(name: string, models: Model[] | null): string[] {
  const { best, everyday, cheap } = pickModels(models ?? []);
  const order = { opus: [best, everyday], fable: [best, everyday], sonnet: [cheap, everyday], haiku: [cheap] }[name.toLowerCase()] ?? [];
  return [...new Set(order.filter((m): m is string => m !== undefined))];
}

function judge(line: string, models: Model[] | null, hasClaude: boolean, paths: [RegExp, string][]): Pick<Misfit, "why" | "fixes"> | null {
  // Tools, commands and paths have one new name each. A model has several, so its fixes build on that.
  let text = line;
  let isKnown = true;
  const whys: string[] = [];
  const swap = (find: RegExp, to: string | null | ((match: string) => string | null), why: string) => {
    if (!new RegExp(find.source, find.flags.replace("g", "")).test(text)) return;
    whys.push(why);
    const code = codeSpans(text);
    text = text.replace(find, (match, ...rest: unknown[]) => {
      const next = typeof to === "function" ? to(match) : to;
      if (next === null) isKnown = false;
      const at = rest.findLast((part) => typeof part === "number") as number;
      return next === null ? match : inPlace(code, at, match, next);
    });
  };
  for (const { find, to, why } of TOOLS) swap(find, to, why);
  swap(COMMAND, (match) => COMMANDS[match.slice(1).toLowerCase()] ?? null, "This is a command of Claude Code. Codex has another one, or none.");
  for (const [find, to] of paths) swap(find, to, "This stands somewhere else in Codex.");
  if (!line.startsWith("#") && !/\bAGENTS\.md\b/.test(line)) swap(/(?<![/\w.~-])CLAUDE\.md\b/g, "AGENTS.md", "Codex reads AGENTS.md, not CLAUDE.md.");

  const finds = ART.test(line) ? SURE : MODELS;
  const names = PROGRAM.test(line) ? [] : [...new Set(finds.flatMap((find) => [...line.matchAll(find)].map((match) => (match[1] ?? "").toLowerCase())))];
  const plain = isKnown && text !== line ? text : null;
  if (names.length === 0) return whys.length === 0 ? null : { why: whys.join(" "), fixes: plain ? [{ label: `"${plain}"`, to: plain }] : [] };

  const said = names.map((name) => `${name[0]?.toUpperCase()}${name.slice(1)}`).join(" and ");
  whys.push(`Codex doesn't have ${said}.`);
  if (!isKnown) return { why: whys.join(" "), fixes: [] };
  const fixes: Misfit["fixes"] = [];
  const options = new Map(names.map((name) => [name, choices(name, models)]));
  const most = Math.min(2, Math.max(...[...options.values()].map((list) => list.length)));
  for (let n = 0; n < most; n++) {
    let to = text;
    const used = new Set<string>();
    for (const find of finds) {
      const taken = [...codeSpans(to), ...quotes(to)]; // here a name takes no backticks of its own
      to = to.replace(find, (match, name: string, at: number) => {
        const list = options.get(name.toLowerCase()) ?? [];
        const model = list[n] ?? list[0];
        if (!model) return match;
        used.add(model);
        return isInside(taken, at, at + match.length) ? model : `\`${model}\``;
      });
    }
    fixes.push({ label: `use ${[...used].join(" and ")}`, to });
  }
  const [only] = names;
  if (hasClaude && only && names.length === 1) fixes.push({ label: `call ${said} through Claude Code (Codex may ask for network access)`, to: `${text} (${said} isn't in Codex. Run it through Claude Code: \`claude -p --model ${only} "<the task>"\`.)` });
  return { why: whys.join(" "), fixes };
}

/** Paths under ~/.claude that Hermitcrab gave another place. */
function pathsFor(setup: Contents["setup"]): [RegExp, string][] {
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = String.raw`(?:~|\$HOME|/(?:home|Users)/[^/\s]+)/\.claude/`;
  const out: [RegExp, string][] = [[new RegExp(String.raw`${start}CLAUDE\.md\b`, "g"), "~/.codex/AGENTS.md"]];
  const seen = new Set<string>();
  for (const path of setup.keys()) {
    const [folder = "", ...rest] = path.split("/");
    const name = folder === "skills" ? (rest[0] ?? "") : rest.join("/").replace(/\.md$/, "");
    if (seen.has(`${folder}/${name}`) || path === "rules/CLAUDE.md") continue;
    seen.add(`${folder}/${name}`);
    if (folder === "skills") out.push([new RegExp(`${start}skills/${escape(name)}(?![\\w-])`, "g"), `~/.agents/skills/${name}`]);
    if (folder === "commands") out.push([new RegExp(`${start}commands/${escape(name)}\\.md\\b`, "g"), `~/.agents/skills/${name.replaceAll("/", "-")}`]);
    if (folder === "rules") out.push([new RegExp(`${start}rules/${escape(name)}\\.md\\b`, "g"), "~/.codex/AGENTS.md"]);
    if (folder === "subagents") out.push([new RegExp(`${start}agents/${escape(name)}\\.md\\b`, "g"), `~/.codex/agents/${name}.toml`]);
  }
  return out;
}
