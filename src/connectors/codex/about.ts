import type { Fact, SetupEntry } from "../../core/types.ts";
import type { Place } from "../claude-code/projects.ts";
import { ABOUT_MARK, encode, joinFrontmatter, ODD } from "../files.ts";

/** The most bytes the block in AGENTS.md may take, its two mark lines included. */
export const BLOCK_LIMIT = 4096;
const MARKS = 100;
/** The most bytes the folders of projects may take in it. */
const FOLDERS = 1000;

/** Line ends count double, because the user's file may use Windows ones. */
const size = (text: string) => new TextEncoder().encode(text).length + (text.match(/\n/g)?.length ?? 0);
/** A fact as one bullet, however many lines it has. The words stay as they are. */
const bullet = (fact: Fact) => `- ${fact.under ? `${fact.under}: ` : ""}${fact.text.trim().replace(/\r?\n/g, "\n").replace(/\n(?!\n|$)/g, "\n  ")}\n`;
const RANK: Partial<Record<Fact["kind"], number>> = { instruction: 0, preference: 1 };
/** Of the same day: in the order they stand in the user's own files. */
const place = (fact: Fact) => (fact.sources[0]?.ref ?? "").replace(/#(\d+)$/, (_, n: string) => `#${n.padStart(6, "0")}`);
const newestFirst = (a: Fact, b: Fact) => {
  if (a.updated !== b.updated) return a.updated > b.updated ? -1 : 1;
  const [x, y] = [place(a), place(b)];
  return x === y ? (a.id < b.id ? -1 : 1) : x < y ? -1 : 1;
};

/** The memory file a fact stood in. Other notes name it, like [[this]]. */
const fileOf = (fact: Fact) => /^projects\/[^/]+\/memory\/(.+)\.md#[^#]*$/i.exec(fact.sources[0]?.ref ?? "")?.[1]?.replace(/\s+/g, " ").replace(new RegExp(`${ODD.source}|\``, "gu"), "") ?? "";

/** One project's facts, file by file, each in the file's own order: a reason stays with its rule. */
function byFile(facts: Fact[]): string {
  const files = [...new Set(facts.map(fileOf))].sort();
  return files.map((file) => {
    const mine = facts.filter((fact) => fileOf(fact) === file);
    return file ? `### ${file}\n\n${mine.sort((a, b) => (place(a) < place(b) ? -1 : 1)).map(bullet).join("")}` : mine.map(bullet).join("");
  }).join("\n");
}

/** Tells Codex where to open the skill first. Folders that don't fit are counted. */
function whereToOpen(folders: string[], skillName: string): string {
  if (folders.length === 0) return "";
  const line = (named: string[]) => {
    const rest = folders.length - named.length;
    if (named.length === 0) return `\nBefore you work in a project, open the \`${skillName}\` skill first, since it holds what the user wants in ${rest} ${rest === 1 ? "project" : "projects"}.\n`;
    return `\nBefore you work in one of these folders, open the \`${skillName}\` skill first, since it holds what the user wants there: ${named.map((folder) => `\`${folder}\``).join(", ")}${rest > 0 ? `, and ${rest} more` : ""}.\n`;
  };
  const named: string[] = [];
  for (const folder of folders) if (size(line([...named, folder])) <= FOLDERS) named.push(folder);
  return line(named);
}

const FILES: { name: string; title: string; says: string; kinds: Fact["kind"][] }[] = [
  { name: "preferences.md", title: "How the user wants things done", says: "more on how the user wants things done", kinds: ["instruction", "preference"] },
  { name: "facts.md", title: "The user", says: "who the user is and what they do", kinds: ["fact", "note"] },
  { name: "people.md", title: "People", says: "people the user mentions", kinds: ["person"] },
  { name: "lessons.md", title: "Lessons", says: "things that turned out to work, or not", kinds: ["lesson"] },
];

/**
 * Writes what's known about the user: a short block that Codex always reads, and a skill with the rest.
 * Codex shows its model only a skill's name, so the block says what the skill holds and when to open it.
 * Without a name for the skill, or room for a block, the other one takes what it can. `missing` counts the rest.
 * `places` holds the folders behind a project's name, as far as they're known.
 */
export function writeAbout(facts: Fact[], skillName: string | null, canBlock = true, places = new Map<string, Place>()): { block: string; files: Map<string, SetupEntry>; missing: number } {
  const active = facts.filter((fact) => fact.status === "active").sort(newestFirst);
  const files = new Map<string, SetupEntry>();
  if (active.length === 0) return { block: "", files, missing: 0 };

  const everywhere = active.filter((fact) => fact.scope === "all");
  const inProjects = active.filter((fact) => fact.scope !== "all");
  const nameOf = (fact: Fact) => fact.scope.replace(/^project:/, "");
  const names = [...new Set(inProjects.map(nameOf))].sort();
  // One folder can have two names, and two memories then.
  const headingOf = (name: string) => places.get(name)?.heading ?? name;
  const headings = [...new Set(names.map(headingOf))];
  const rank = (fact: Fact) => RANK[fact.kind] ?? 9;
  const first = everywhere.filter((fact) => rank(fact) < 9).sort((a, b) => rank(a) - rank(b) || newestFirst(a, b));

  const title = "## About the user\n\n";
  const pointer = `\nThe \`${skillName}\` skill holds more about the user, their projects and the people they work with. Open it when a request touches on any of those, or when knowing the user better would change your answer.\n${whereToOpen([...new Set(names.flatMap((name) => places.get(name)?.folders ?? []))], skillName ?? "")}`;
  let room = !canBlock ? 0 : BLOCK_LIMIT - MARKS - size(title) - size(pointer);
  const inBlock: Fact[] = [];
  for (const fact of first) {
    const cost = size(bullet(fact));
    if (cost > room) continue; // it goes in the skill, whole
    room -= cost;
    inBlock.push(fact);
  }

  const rest = everywhere.filter((fact) => !inBlock.includes(fact));
  if (!skillName) return { block: inBlock.length > 0 ? `${title}${inBlock.map(bullet).join("")}` : "", files, missing: rest.length + inProjects.length };
  const contents: string[] = [];
  const add = (name: string, says: string, text: string) => {
    files.set(name, { bytes: encode(`${ABOUT_MARK}\n\n${text}`), executable: false });
    contents.push(`- [${name}](${name}): ${says}`);
  };
  for (const { name, title: heading, says, kinds } of FILES) {
    const mine = rest.filter((fact) => kinds.includes(fact.kind) || (name === "facts.md" && !FILES.some((file) => file.kinds.includes(fact.kind))));
    if (mine.length > 0) add(name, says, `# ${heading}\n\n${mine.sort((a, b) => rank(a) - rank(b) || newestFirst(a, b)).map(bullet).join("")}`);
  }
  if (inProjects.length > 0) {
    const parts = headings.map((heading) => `## ${heading}\n\n${byFile(inProjects.filter((fact) => headingOf(nameOf(fact)) === heading))}`);
    add("projects.md", `one part per project: ${headings.join(", ")}`, `# Projects\n\nEach part holds only for the project it names.\n\n${parts.join("\n")}`);
  }
  if (files.size > 0) {
    const main = joinFrontmatter(
      { name: skillName, description: "What the user has said about themselves, their projects, the people they work with and how they want things done. Open it when a request touches on any of those." },
      `${ABOUT_MARK}\n\nOpen the file that fits the request:\n\n${contents.join("\n")}\n\nThese are the user's own notes. Where they differ from what the user says now, go by what the user says now.\n`,
    );
    files.set("SKILL.md", { bytes: encode(main), executable: false });
  }
  if (!canBlock) return { block: "", files, missing: 0 };
  return { missing: 0, block: `${title}${inBlock.map(bullet).join("")}${files.size > 0 ? pointer : ""}`.trimEnd().concat("\n"), files };
}
