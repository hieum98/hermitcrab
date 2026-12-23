import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fill } from "../claude-code-to-codex/homes.ts";

/**
 * A made-up desktop: links and the clipboard go through programs that write down what they got. `answer` is the body of a
 * function (q) that gives what the user would copy after the message was sent. Without it nothing is copied.
 */
export async function madeUpDesktop(dir: string, { app = true, answer }: { app?: boolean; answer?: string } = {}) {
  const [links, clip] = [join(dir, "links"), join(dir, "clip")];
  const program = (body: string) => ({ run: `#!${process.execPath}\nconst fs = require("node:fs");\nconst args = process.argv.slice(2);\n${body}\n` });
  await fill(dir, {
    "links/.keep": "", clip: "something else",
    "bin/xdg-mime": program(app ? 'console.log("claude.desktop");' : ""),
    "bin/xclip": program(`if (args.includes("-o")) process.stdout.write(fs.readFileSync(${JSON.stringify(clip)}));\nelse fs.writeFileSync(${JSON.stringify(clip)}, fs.readFileSync(0));`),
    "bin/xdg-open": program(`fs.writeFileSync(${JSON.stringify(links)} + "/" + String(fs.readdirSync(${JSON.stringify(links)}).length).padStart(4, "0"), args[0]);
const answer = (q) => { ${answer ?? "return null;"} };
const q = args[0].startsWith("claude:") ? new URL(args[0]).searchParams.get("q") : fs.readFileSync(${JSON.stringify(clip)}, "utf8");
const got = answer(q ?? "");
if (got !== null) fs.writeFileSync(${JSON.stringify(clip)}, got);`),
  });
  return {
    env: { PATH: `${dir}/bin:/usr/bin:/bin`, DISPLAY: ":9" },
    links: async () => Promise.all((await readdir(links)).filter((name) => name !== ".keep").sort().map((name) => readFile(join(links, name), "utf8"))),
    clip: () => readFile(clip, "utf8"),
    copy: (text: string) => writeFile(clip, text),
  };
}
/** Claude did as it was told: everything new stands in its memory. */
export const ALL_THERE = 'const lines = [...q.replace(/^Forget:\\n(?:- .*\\n)*/m, "").matchAll(/^- (?:\\[[\\d-]+\\] )?(.+)$|^  new: (.+)$/gm)].map((m) => m[1] ?? m[2]).filter((line) => !line.startsWith("old: ")); return "Done!\\n\\nMEMORY START\\n" + lines.map((l) => "- " + l).join("\\n") + "\\nMEMORY END\\nAnything else?";';
export const messageIn = (link: string | undefined): string => new URL(link ?? "about:blank").searchParams.get("q") ?? "";
