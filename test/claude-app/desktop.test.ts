// Opening Claude's desktop app.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { desktop } from "../../src/bridge/desktop.ts";
import { madeUpDesktop } from "../helpers/desktop.ts";
import { home } from "../helpers/homes.ts";

describe("chat-sync, the desktop", () => {
  it("test_r11_a_link_that_keeps_its_program_running_is_open", async () => {
    const dir = await home({ "bin/xdg-open": { run: "#!/bin/sh\nsleep 8\n" } });
    const before = Date.now();
    expect(await desktop("linux", { PATH: `${dir}/bin:/usr/bin:/bin`, DISPLAY: ":9" }, dir).open("https://example.com")).toBe(true);
    expect(Date.now() - before).toBeLessThan(5000);
  });
  it("test_r11_over_ssh_there_is_no_desktop", async () => {
    const dir = await home();
    const desk = await madeUpDesktop(dir);
    const got = desktop("linux", { ...desk.env, SSH_CONNECTION: "1 2 3 4" }, dir);
    expect([await got.open("https://example.com"), await got.copy("x"), await got.paste(), await got.hasClaudeApp()]).toEqual([false, false, null, false]);
  });
  it("test_r11_mac_and_windows_use_their_own_programs", async () => {
    const note = (name: string) => ({ run: `#!/bin/sh\necho "${name} $*" >> "$HOME/ran"\ncat > /dev/null\necho pasted\n` });
    const dir = await home({ "bin/open": note("open"), "bin/pbcopy": note("pbcopy"), "bin/pbpaste": note("pbpaste"), "bin/rundll32": note("rundll32"), "bin/powershell": note("powershell"), ".keep": "" });
    for (const platform of ["darwin", "win32"]) {
      const got = desktop(platform, { PATH: `${dir}/bin:/usr/bin:/bin` }, dir);
      expect([await got.open("claude://x"), await got.copy("x"), await got.paste()]).toEqual([true, true, "pasted\n"]);
    }
    const ran = await readFile(join(dir, "ran"), "utf8");
    expect(ran).toMatch(/open claude:\/\/x\npbcopy \npbpaste \nrundll32 url\.dll,FileProtocolHandler claude:\/\/x\npowershell .*Set-Clipboard.*\npowershell .*Get-Clipboard/);
  });
});
