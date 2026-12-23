import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { findProgram, runProgram } from "./program.ts";

/** The user's desktop: it opens links and holds a clipboard. Over SSH there's none. */
export interface Desktop {
  hasClaudeApp(): Promise<boolean>;
  /** Each returns false, or null, when that isn't possible here. */
  open(link: string): Promise<boolean>;
  copy(text: string): Promise<boolean>;
  paste(): Promise<string | null>;
}

const SECONDS = 15;
type Call = [name: string, ...args: string[]];
const POWERSHELL: Call = ["powershell", "-NoProfile", "-NonInteractive", "-Command"];
const UTF8 = "[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false);";

const CALLS: Record<string, { open: Call[]; copy: Call[]; paste: Call[] }> = {
  darwin: { open: [["open"]], copy: [["pbcopy"]], paste: [["pbpaste"]] },
  win32: {
    open: [["rundll32", "url.dll,FileProtocolHandler"]],
    copy: [[...POWERSHELL, `${UTF8} Set-Clipboard -Value ([Console]::In.ReadToEnd())`]],
    paste: [[...POWERSHELL, `${UTF8} Get-Clipboard -Raw`]],
  },
  linux: {
    open: [["xdg-open"]],
    copy: [["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]],
    paste: [["wl-paste", "--no-newline"], ["xclip", "-selection", "clipboard", "-o"], ["xsel", "--clipboard", "--output"]],
  },
};

export function desktop(platform: string, env: NodeJS.ProcessEnv, home: string): Desktop {
  const calls = CALLS[platform];
  const isThere = calls !== undefined && !env.SSH_CONNECTION && (platform !== "linux" || Boolean(env.DISPLAY || env.WAYLAND_DISPLAY));
  // pbcopy goes by the language settings, and without any it breaks letters like é.
  const here = { ...env, HOME: home, ...(platform === "darwin" && { LC_ALL: "en_US.UTF-8" }) };
  const cwd = home;
  /** The first of these programs that's here and does its work. */
  const first = async <T>(list: Call[], use: (path: string, args: string[]) => Promise<T | null>): Promise<T | null> => {
    if (!isThere) return null;
    for (const [name, ...args] of list) {
      if (name.startsWith("wl-") && !env.WAYLAND_DISPLAY) continue;
      const path = await findProgram(name, env);
      const got = path === null ? null : await use(path, args);
      if (got !== null) return got;
    }
    return null;
  };
  // A clipboard program on Linux goes on running to hold the text, so only its own end counts and not that of its output.
  const tell = (path: string, args: string[], input: string): Promise<true | null> => new Promise((resolve) => {
    const child = spawn(path, args, { cwd, env: here, stdio: ["pipe", "ignore", "ignore"], timeout: SECONDS * 1000 });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    child.on("error", () => resolve(null));
    child.on("exit", (code) => resolve(code === 0 ? true : null));
  });
  return {
    async hasClaudeApp() {
      if (!isThere) return false;
      const exists = (path: string) => stat(path).then(() => true, () => false);
      if (platform === "darwin") return (await exists("/Applications/Claude.app")) || exists(join(home, "Applications/Claude.app"));
      const [name, ...args]: Call = platform === "win32" ? ["reg", "query", "HKCU\\Software\\Classes\\claude"] : ["xdg-mime", "query", "default", "x-scheme-handler/claude"];
      const path = await findProgram(name, env);
      return Boolean(path && (await runProgram(path, args, { cwd, env: here, seconds: SECONDS }))?.trim());
    },
    // Some programs that open a link run on for as long as what they opened. So one that's still there after a while did its work.
    open: async (link) => (await first(calls?.open ?? [], (path, args) => new Promise<true | null>((resolve) => {
      const child = spawn(path, [...args, link], { cwd, env: here, stdio: "ignore", detached: platform !== "win32" });
      child.unref();
      const soon = setTimeout(() => resolve(true), 2500);
      const end = (is: true | null) => {
        clearTimeout(soon);
        resolve(is);
      };
      child.on("error", () => end(null));
      child.on("exit", (code) => end(code === 0 ? true : null));
    }))) ?? false,
    copy: async (text) => (await first(calls?.copy ?? [], (path, args) => tell(path, args, text))) ?? false,
    paste: () => first(calls?.paste ?? [], (path, args) => runProgram(path, args, { cwd, env: here, seconds: SECONDS })),
  };
}
