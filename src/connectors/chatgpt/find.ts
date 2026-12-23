import { open, readdir, readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { readChatGPTExport } from "./zip.ts";
import { ExportError, type ChatExport } from "./types.ts";

const GB = 1024 ** 3;
/** How many of the newest ZIPs are looked at. */
const MOST = 30;

export interface FoundExport {
  path: string;
  name: string;
  export: ChatExport;
  /** Newer files that look like an export but are damaged. */
  damaged: string[];
}

/** Reads an export at a path the user gave. Throws ExportError when it's none. */
export async function readExport(path: string): Promise<FoundExport> {
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new ExportError("bad_export", `There's no file at ${path}.`);
  if (info.size > GB) throw new ExportError("too_large", "The export is larger than 1 GB, which this version doesn't read.");
  return { path, name: basename(path), damaged: [], export: readChatGPTExport(new Uint8Array(await readFile(path)), { maxBytes: GB }) };
}

/** The newest ChatGPT export in the Downloads folder. Null when there's none. */
export async function findExport(home: string): Promise<FoundExport | null> {
  const folder = join(home, "Downloads");
  const files = await Promise.all((await readdir(folder).catch(() => [])).filter((name) => /\.zip$/i.test(name) || name === "conversations.json").map(async (name) => ({ path: join(folder, name), info: await stat(join(folder, name)).catch(() => null) })));
  const damaged: string[] = [];
  for (const { path } of files.filter(({ info }) => info?.isFile()).sort((a, b) => (b.info?.mtimeMs ?? 0) - (a.info?.mtimeMs ?? 0)).slice(0, MOST)) {
    if (path.endsWith(".zip") && !(await mayHoldChats(path))) continue;
    try {
      return { ...(await readExport(path)), damaged };
    } catch (error) {
      if (!(error instanceof ExportError) || error.code === "too_large") throw error;
      if (error.code === "corrupt_zip" || / is not JSON\.$/.test(error.message)) damaged.push(basename(path)); // else another AI's export
    }
  }
  return null;
}

/** A ZIP lists its files at its end, so most can be passed over without reading them whole. */
async function mayHoldChats(path: string): Promise<boolean> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const length = Math.min(size, 4 * 1024 * 1024);
    const { buffer } = await file.read(Buffer.alloc(length), 0, length, size - length);
    return buffer.includes("conversations");
  } finally {
    await file.close();
  }
}
