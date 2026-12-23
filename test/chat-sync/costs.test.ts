// C3: reading runs on the user's plan. With an API key it costs money, so nothing reads without a yes to that.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fill } from "../claude-code-to-codex/homes.ts";
import { facts } from "../claude-code-to-codex/cli.ts";
import { press } from "../self-check/press.ts";
import { signedIn } from "../self-check/stand-in.ts";
import { withChats } from "./chats.ts";

const ONE = [{ id: "c1", says: ["you: Fact: the user keeps bees"] }];
const ANSWER = JSON.stringify({ facts: [{ chat: "1", text: "Keeps bees", quote: "the user keeps bees", kind: "fact", private: false }] });
/** Signed in with a plan, or not at all, and it notes down whether it got an API key. */
const claude = (plan: boolean) => ({ "bin/claude": { run: `#!/bin/sh
if [ "$1" = auth ]; then
  ${plan ? 'echo "{\\"loggedIn\\":true,\\"authMethod\\":\\"claude.ai\\",\\"apiProvider\\":\\"firstParty\\"}"; exit 0' : '[ -n "$ANTHROPIC_API_KEY" ] || exit 1; echo "{\\"loggedIn\\":true,\\"authMethod\\":\\"api_key\\",\\"apiProvider\\":\\"firstParty\\"}"; exit 0'}
fi
cat > /dev/null
echo "key:$ANTHROPIC_API_KEY" >> "$HOME/ran"
cat <<'END'
${JSON.stringify({ type: "result", is_error: false, result: ANSWER })}
END
` } });
const start = async (plan: boolean) => {
  const dir = await withChats(ONE);
  await fill(dir, claude(plan));
  return { dir, env: { PATH: `${dir}/bin:/usr/bin:/bin`, ANTHROPIC_API_KEY: "made-up" }, ran: () => readFile(join(dir, "ran"), "utf8").catch(() => "") };
};

describe("C3", () => {
  it("test_c3_a_plan_goes_before_a_key", async () => {
    const { dir, env, ran } = await start(true);
    const got = await press("import chatgpt --yes", dir, [], { env, interactive: false });
    expect(got.said).toContain("your own plan");
    expect(await ran()).toBe("key:\n");
    expect(await facts(dir)).toEqual(["Keeps bees"]);
  });

  it("test_c3_a_key_is_named_and_needs_a_yes", async () => {
    const { dir, env, ran } = await start(false);
    const alone = await press("import chatgpt --yes", dir, [], { env, interactive: false });
    expect(alone.said).toMatch(/costs money/);
    expect(await ran()).toBe("");
    const got = await press("import chatgpt", dir, ["y", "y"], { env });
    expect(got.asked[0]?.question).toMatch(/API key.*costs money/);
    expect(await facts(dir)).toEqual(["Keeps bees"]);
  });

  it("test_c3_codex_with_a_key_does_not_read_its_instructions_by_itself", async () => {
    const dir = await withChats([]);
    await fill(dir, { ".claude/CLAUDE.md": "Always answer in haiku.\n" });
    const { env, requests } = await signedIn(dir, () => ({ lines: [] }));
    const path = join(dir, "bin/codex");
    const now = await readFile(path, "utf8");
    await fill(dir, { "bin/codex": { run: now.replace("login) exit 0", 'login) echo "Logged in using an API key" >&2; exit 0') } });
    const got = await press("port --from claude-code --to codex", dir, ["y"], { env });
    expect(got.said).toMatch(/costs money/);
    expect(requests).toHaveLength(0);
  });
});
