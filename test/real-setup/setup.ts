import { join } from "node:path";
import { fill, home, type Tree } from "../claude-code-to-codex/homes.ts";

export const slug = (path: string): string => path.replace(/[^A-Za-z0-9]/g, "-");

/** A Codex that only lists its models, and does it at once. */
export const quickCodex: Tree = {
  "bin/codex": { run: `#!/bin/sh\n[ "$1 $2" = "debug models" ] || exit 1\necho '${JSON.stringify({ models: [["gpt-6-sol", "For everyday work"], ["gpt-6-luna", "Fast and affordable"]].map(([slug, description]) => ({ slug, description, visibility: "list" })) })}'\n` },
};
export const quick = (dir: string): NodeJS.ProcessEnv => ({ PATH: `${join(dir, "bin")}:/usr/bin:/bin` });

export const typed = (type: string, body: string): string => `---\nname: x\ndescription: d\nmetadata:\n  type: ${type}\n---\n${body}`;

/** What `~/.claude.json` says about projects, besides things that are nobody's business. */
export const account = (folders: string[], more: Record<string, unknown> = {}): string => JSON.stringify({ oauthAccount: { emailAddress: "planted@example.com" }, projects: Object.fromEntries(folders.map((folder) => [folder, { history: ["PLANTED-HISTORY"], lastCost: 1 }])), ...more });

/** A home where Claude Code was used in these projects. Folders are absolute, or stand in the home. `memory` is by folder, then by file. */
export async function withProjects(memory: Record<string, Record<string, string>>, tree: Tree = {}, at?: string): Promise<string> {
  const dir = at ?? (await home());
  const full = (folder: string) => (folder.startsWith("/") ? folder : join(dir, folder));
  const files = Object.entries(memory).flatMap(([folder, notes]) => Object.entries(notes).map(([name, text]) => [`.claude/projects/${slug(full(folder))}/memory/${name}`, text]));
  await fill(dir, { ".claude/CLAUDE.md": "Be brief.\n", ".claude.json": account(Object.keys(memory).map(full)), ...quickCodex, ...Object.fromEntries(files), ...tree });
  return dir;
}
