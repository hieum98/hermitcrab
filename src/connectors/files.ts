import { createHash } from "node:crypto";
import { chmod, mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { parse, stringify } from "yaml";
import type { LeftOut, SetupEntry } from "../core/types.ts";

export const sha256 = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
export const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
/** Text exactly as it's stored, or null when the bytes aren't UTF-8 and would be damaged by writing them back. */
export function decodeExactly(bytes: Uint8Array): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}
/** Signs that steer what is shown, or turn it around. */
export const ODD = /[\p{Cc}\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
export const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A file's bytes, or null when there's no such file. */
export async function readOrNull(path: string): Promise<Uint8Array | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
}

export async function writeTree(root: string, files: Map<string, SetupEntry>): Promise<void> {
  for (const [path, entry] of files) {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, entry.bytes);
    if (entry.executable) await chmod(file, 0o755);
  }
}

const SKIP = new Set([".git", "node_modules", ".DS_Store"]);

/**
 * Every file under a folder, sorted by path. A link is followed only while it stays inside
 * the folder, so it can't pull in a private file from somewhere else. `unread` is called when a file
 * can't be read this time, so that nobody takes it for removed.
 */
export async function readTree(root: string, label: string, leftOut: LeftOut[], unread: () => void = () => {}): Promise<Map<string, SetupEntry>> {
  const files = new Map<string, SetupEntry>();
  const top = await realpath(root).catch(() => null);
  if (!top) return files;
  const skip = (path: string, reason: string) => leftOut.push({ item: `${label}: ${path}`, reason });

  const walk = async (folder: string, parents: string[]): Promise<void> => {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => null);
    if (!entries) {
      skip(relative(top, folder) || ".", "This folder couldn't be read.");
      unread();
      return;
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = join(folder, entry.name);
      const path = relative(top, full).split(sep).join("/");
      if (SKIP.has(entry.name)) {
        if (entry.name !== ".DS_Store") skip(path, "Tool folders like this one aren't copied.");
        continue;
      }
      const real = await realpath(full).catch(() => null);
      if (!real) {
        skip(path, "This link points to nothing.");
        unread();
        continue;
      }
      if (entry.isSymbolicLink() && !(real === top || real.startsWith(top + sep))) {
        skip(path, "This link leads out of the folder, so it wasn't followed.");
        continue;
      }
      const info = await stat(real);
      if (info.isDirectory()) {
        if (parents.includes(real)) skip(path, "This link leads back to its own folder.");
        else await walk(full, [...parents, real]);
      } else if (info.isFile()) {
        const bytes = await readFile(real).catch(() => null);
        if (bytes) files.set(path, { bytes, executable: (info.mode & 0o111) !== 0 });
        else {
          skip(path, "This file couldn't be read.");
          unread();
        }
      } else skip(path, "This isn't an ordinary file.");
    }
  };
  await walk(top, [top]);
  return files;
}

/**
 * Splits a Markdown file into the settings at its top and its text.
 * People write `description: Use when: asked`, which isn't valid YAML, so simple `name: value` lines are read by hand then.
 */
export function splitFrontmatter(text: string): { data: Record<string, unknown>; body: string } {
  const match = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return { data: {}, body: text };
  const head = match[1] ?? "";
  const body = text.slice(match[0].length);
  try {
    const data: unknown = parse(head);
    if (data === null || data === undefined) return { data: {}, body };
    if (typeof data === "object" && !Array.isArray(data)) return { data: data as Record<string, unknown>, body };
  } catch {
    const data = readLoosely(head);
    if (data) return { data, body };
  }
  return { data: {}, body: text }; // no settings after all: the whole file is text
}

/** Reads `name: value` lines, and lines set in below a name, without YAML's rules about colons. Null when it's not that. */
function readLoosely(head: string): Record<string, unknown> | null {
  const data: Record<string, unknown> = {};
  let last = "";
  const plain = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, "$2");
  for (const line of head.split(/\r?\n/).filter((l) => l.trim())) {
    const [, inset = "", item, name, value = ""] = /^(\s*)(?:(-)\s+.*|([A-Za-z][\w-]*):(?:[ \t]+(.*))?)$/.exec(line) ?? [];
    if (item && last) {
      const list = Array.isArray(data[last]) ? (data[last] as string[]) : [];
      data[last] = [...list, plain(line.replace(/^\s*-\s+/, ""))];
    } else if (name && !inset) data[(last = name)] = plain(value);
    else if (name && last && (data[last] === "" || typeof data[last] === "object") && !Array.isArray(data[last])) data[last] = { ...(data[last] as object), [name]: plain(value) };
    else if (inset && last && typeof data[last] === "string") data[last] = `${data[last] as string} ${line.trim()}`.trim();
    else return null;
  }
  return data;
}

export const joinFrontmatter = (data: Record<string, unknown>, body: string): string => `---\n${stringify(data, { lineWidth: 0 })}---\n${body}`;

/** Stands in every file of the skill about the user, so that nothing in it is ever collected as setup. */
export const ABOUT_MARK = "<!-- hermitcrab:about-the-user -->";

export interface WithoutOurs {
  text: string;
  /** The setup parts that were taken out. They can hold the only copy of what the user wrote. */
  setup: string[];
  /** True when a part about the user has lost its end mark, so nobody can tell where it stops. */
  broken: boolean;
}

/** Takes out what Hermitcrab wrote into a file, so that it's never collected as the user's own. */
export function withoutOurs(text: string): WithoutOurs {
  if (text.includes(ABOUT_MARK)) return { text: "", setup: [], broken: false };
  const setup: string[] = [];
  let rest = text.replace(/^<!-- hermitcrab:(\w+):start -->\r?\n([\s\S]*?)^<!-- hermitcrab:\1:end [0-9a-f]* -->(?:\r?\n|$)/gm, (_, name: string, part: string) => {
    if (name === "setup") setup.push(part);
    return "";
  });
  const open = rest.search(/^<!-- hermitcrab:about:start -->\r?$/m);
  if (open >= 0) rest = rest.slice(0, open);
  return { text: rest, setup, broken: open >= 0 };
}

/** The first paragraph on one line, for a description nobody wrote. */
export function firstWords(body: string): string {
  const line = (body.trim().split(/\n\s*\n/)[0] ?? "").replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim();
  return line.length > 200 ? `${line.slice(0, line.lastIndexOf(" ", 200))}...` : line;
}
