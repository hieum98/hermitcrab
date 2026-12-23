// What the fresh reviewer of this feature found, each as a test.
import { mkdir, readdir, readFile, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { desktop } from "../../src/bridge/desktop.ts";
import { whatArrived } from "../../src/connectors/claude-app/arrived.ts";
import { partsOf } from "../../src/connectors/chatgpt/facts.ts";
import { factsFromList, isPrivate } from "../../src/connectors/chatgpt/rules.ts";
import { readChatGPTExport } from "../../src/connectors/chatgpt/zip.ts";
import { chatAsFile } from "../../src/connectors/chatgpt/whole.ts";
import { takeOutKeys } from "../../src/guard/scanner.ts";
import { fill, home, KEY } from "../claude-code-to-codex/homes.ts";
import { about, facts, machine, memoryFolder, saved, withMemory } from "../claude-code-to-codex/cli.ts";
import { press } from "../self-check/press.ts";
import { download, madeUpClaude, talk, withChats, zipped, type Talk } from "./chats.ts";
import { ALL_THERE, madeUpDesktop, messageIn } from "./desktop.ts";

const NO_AI = "import chatgpt --no-ai";
const GO = "port --from chatgpt --to claude-app --no-ai";
const TO_CLAUDE = "pull --to claude-app";
const none = { PATH: "/usr/bin:/bin" };
const says = (...lines: string[]): Talk[] => [{ id: "c1", title: "Talk", says: lines.map((line) => `you: ${line}`) }];
const FACTS = `return { facts: chats.flatMap((c) => [...c.text.matchAll(/Fact: (.+)/g)].map((m) => ({ chat: c.id, text: m[1], quote: m[1], kind: "fact", private: false }))) };`;

describe("R5: keys", () => {
  const sent = async (text: string) => (await partsOf(readChatGPTExport(JSON.stringify([talk({ id: "a", says: [`you: ${text}`] })])).chats)).map((part) => part.text).join("\n");
  it("test_r5_keys_go_before_a_long_message_is_cut", async () => {
    for (const secret of ["my password is Hunter2secret99xyz", KEY]) for (const at of [0, 5, 15, 20, 30]) {
      const text = `${"a ".repeat(3000)}${secret} ${"b ".repeat(2000 - at)}`;
      expect(await sent(text)).not.toContain(secret.slice(-12));
    }
  });
  it.each(["my password Hunter2secret99", "my password:\nHunter2secret99", `-----BEGIN RSA PRIVATE KEY-----\n${"MIIEowIBAAKCAQEA0Zx9".repeat(3)}\n${"q8Rv5tKLwz1hN0aB7cYd".repeat(3)}\n-----END RSA PRIVATE KEY-----`])("test_r5_no_key_goes_out: %s", async (text) => {
    const got = await sent(`Before.\n${text}\nAfter.`);
    expect(got).toMatch(/Before\.[\s\S]*After\./);
    expect(got).not.toMatch(/Hunter2|MIIE|q8Rv|END RSA/);
  });
  it("test_r12_a_whole_private_key_is_taken_out_of_a_file", async () => {
    expect(await takeOutKeys(`a\n-----BEGIN PRIVATE KEY-----\n${"q8Rv5tKLwz1hN0aB7cYd".repeat(3)}\n-----END PRIVATE KEY-----\nb`)).not.toContain("q8Rv");
  });
});

describe("R8: private", () => {
  it.each(["Is HIV positive.", "Takes Prozac daily.", "Has epilepsy.", "Is Catholic.", "Owes $20,000 to the bank.", "Makes $90k a year.", "Had a miscarriage in 2023.", "Was in prison for two years.", "Neighbor John is an alcoholic.", "Lives at 12 Elm Street, Springfield.", "I am a heroin addict.", "My ex is stalking me.", "Anna has a dog and an affair", "Bị bệnh tiểu đường từ nhỏ."])("test_r8_private: %s", (text) => {
    expect(factsFromList(text).facts.every((fact) => fact.isPrivate)).toBe(true);
  });
  it.each(["Prefers metric units.", "Works on compilers.", "Has a dog named Miso.", "Lives in Oslo.", "Uses Neovim and tmux.", "I like short answers.", "Is building a tokenizer that counts each token."])("test_r8_not_private: %s", (text) => expect(isPrivate(text, "fact")).toBe(false));

  it("test_r8_numbers_that_identify_are_never_facts", async () => {
    const dir = await withChats(says("Card number is 4111 1111 1111 1111 okay.", "SSN is 078-05-1120 okay."));
    const { env } = await madeUpClaude(dir, `return { facts: [{ chat: "1", text: "Card number is 4111 1111 1111 1111", quote: "Card number is 4111 1111 1111 1111", kind: "fact", private: false }, { chat: "1", text: "SSN is 078-05-1120", quote: "SSN is 078-05-1120", kind: "fact", private: false }] };`);
    expect((await press("import chatgpt", dir, ["y"], { env })).said).not.toMatch(/4111|078/);
  });
});

describe("R9: the same, close, and against each other", () => {
  it("test_r9_signs_make_a_difference", async () => {
    const dir = await withChats(says("I prefer C#.", "I prefer C++.", "I love 🍕 a lot.", "I love 🍣 a lot."));
    const look = await press(`${NO_AI} --dry-run`, dir, [], { env: none });
    for (const text of ["C#", "C++", "🍕", "🍣"]) expect(look.said).toMatch(new RegExp(`^ *\\d+ {2}".*${text.replace(/\+/g, "\\+")}`, "m"));
    expect(whatArrived([{ gone: [], add: { id: "a", text: "Prefers C++", date: "" } }], "- Prefers C#", []).there).toEqual([]);
  });

  it.each([["I like coriander.", "I don't like coriander."], ["I love my job.", "I hate my job."]])("test_r9_the_later_of_two_opposites: %s", async (before, after) => {
    const dir = await withChats([{ id: "a", says: [`you: ${before}`], date: "2024-01-01T00:00:00Z" }, { id: "b", says: [`you: ${after}`], date: "2026-01-01T00:00:00Z" }]);
    await press(NO_AI, dir, ["y"], { env: none });
    expect(await facts(dir)).toEqual([after]);
  });

  it("test_r9_one_newest_takes_the_place_of_a_saved_one", async () => {
    const dir = await withChats([{ id: "a", says: ["you: I live in the city of Bergen."], date: "2020-01-01T00:00:00Z" }]);
    await press(NO_AI, dir, ["y"], { env: none });
    await download(dir, [{ id: "b", says: ["you: I live in the city of Oslo."], date: "2026-01-01T00:00:00Z" }, { id: "c", says: ["you: I live in the city of Paris."], date: "2023-01-01T00:00:00Z" }]);
    const got = await press(`${NO_AI} --yes`, dir, [], { env: none });
    expect(await facts(dir)).toEqual(["I live in the city of Oslo."]);
    expect(got.said).toMatch(/Report[\s\S]*Replaced[\s\S]*Bergen/);
  });

  it("test_r9_the_same_words_do_not_come_back_under_another_name", async () => {
    const dir = await withChats(says("I really hate mornings, honestly.", "I keep eleven bees at home."));
    const answer = (a: string, b: string) => `return { facts: [{ chat: "1", text: ${JSON.stringify(a)}, quote: "I really hate mornings", kind: "fact", private: false }, { chat: "1", text: ${JSON.stringify(b)}, quote: "I keep eleven bees at home", kind: "fact", private: false }] };`;
    const first = await madeUpClaude(dir, answer("Hates mornings", "Keeps eleven bees"));
    await press("import chatgpt", dir, ["y", "1", "r", "y"], { env: first.env });
    await download(dir, says("I really hate mornings, honestly.", "I keep eleven bees at home.", "One more thing."), "later.zip");
    const second = await madeUpClaude(dir, answer("Dislikes getting up early", "Is a beekeeper"));
    const got = await press("import chatgpt", dir, ["y"], { env: second.env });
    expect(got.said).toMatch(/nothing new/i);
    expect(await facts(dir)).toEqual(["Keeps eleven bees"]);
  });

  it("test_r9_a_known_fact_gets_the_chat_as_a_source", async () => {
    const dir = await withMemory({}, "Prefers tabs");
    await press("push", dir, ["y"], { env: none });
    await download(dir, says("I prefer tabs."));
    await press(NO_AI, dir, [], { env: none });
    expect((await saved(dir)).facts[0]?.sources.map((s) => s.ai)).toEqual(["claude-code", "chatgpt"]);
  });

  it("test_r9_said_in_two_chats_is_one_fact_with_two_sources", async () => {
    const dir = await withChats([{ id: "a", says: ["you: I prefer tea."] }, { id: "b", says: ["you: I prefer tea."] }]);
    await press(NO_AI, dir, ["y"], { env: none });
    expect((await saved(dir)).facts.map((f) => f.sources.length)).toEqual([2]);
  });

  it("test_r5_a_dry_run_names_the_ai_and_asks_it_nothing", async () => {
    const dir = await withChats(says("I prefer tea."));
    const { env, requests } = await madeUpClaude(dir, FACTS);
    expect((await press("import chatgpt --dry-run", dir, [], { env })).said).toMatch(/1 chat .*Claude Code[\s\S]*I prefer tea/);
    expect(await requests()).toEqual([]);
  });

  it("test_r9_own_words_are_saved", async () => {
    const dir = await withChats(says("I prefer metric units."));
    await press(NO_AI, dir, ["1", "t", ":Prefers metres", "y"], { env: none });
    expect(await facts(dir)).toEqual(["Prefers metres"]);
  });
});

describe("R2 and R8: again and later", () => {
  const withInstructions = async () => {
    const dir = await home();
    const chat = talk({ id: "c1", says: ["you: Hi."] });
    (chat.mapping as Record<string, { message: Record<string, unknown> }>).m0!.message.metadata = { user_context_message_data: { about_user_message: "I have asthma.", about_model_message: "Be brief." } };
    await fill(dir, { "e.json": JSON.stringify([chat]) });
    return dir;
  };
  it("test_r2_custom_instructions_are_asked_about_once", async () => {
    const dir = await withInstructions();
    await press(`${NO_AI} ${dir}/e.json`, dir, ["1", "t", ":Keep it short", "y"], { env: none });
    const got = await press(`${NO_AI} ${dir}/e.json`, dir, [], { env: none });
    expect(got.said).toMatch(/nothing new/i);
  });

  it("test_r8_later_means_the_next_run_and_again_brings_back_what_was_left_out", async () => {
    const dir = await withChats(says("I prefer tea.", "I am allergic to nuts.", "I prefer long walks."));
    await press(NO_AI, dir, ["1", "l", "y"], { env: none });
    const next = await press(NO_AI, dir, ["y"], { env: none });
    expect(next.said).toMatch(/I prefer tea/);
    expect(next.said).not.toMatch(/allergic|walks/);
    expect(await facts(dir)).toHaveLength(2);
    const again = await press(`${NO_AI} --again --dry-run`, dir, [], { env: none });
    expect(again.said).toMatch(/allergic/);
  });

  it("test_r10_another_export_keeps_what_waits", async () => {
    const dir = await withChats(says("Fact: the user keeps bees"));
    const { env, requests } = await madeUpClaude(dir, FACTS);
    await press("import chatgpt", dir, ["y", "n"], { env });
    await fill(dir, { "other.json": JSON.stringify([talk({ id: "o", says: ["you: Fact: the user sails"] })]) });
    await press(`import chatgpt ${dir}/other.json`, dir, ["y", "y"], { env });
    await press("import chatgpt", dir, ["y"], { env });
    expect(await requests()).toHaveLength(2);
    expect(await facts(dir)).toEqual(["the user keeps bees", "the user sails"]);
  });
});

describe("R10: an AI that doesn't help", () => {
  it("test_r10_one_chat_without_a_usable_answer_does_not_stop_the_rest", async () => {
    const dir = await withChats([...Array.from({ length: 6 }, (_, i): Talk => ({ id: `c${i}`, says: [`you: Fact: The user owns boat number ${i}`] })), { id: "bad", says: ["you: REFUSE ME. I prefer tea."] }]);
    const { env } = await madeUpClaude(dir, `if (text.includes("REFUSE ME")) return "Sorry, I can't help with that."; ${FACTS}`);
    const got = await press("import chatgpt", dir, ["y", "y"], { env });
    expect(await facts(dir)).toHaveLength(7);
    expect(got.said).toMatch(/1 chat.*no usable answer/);
    expect((await press("import chatgpt", dir, [], { env })).said).toMatch(/nothing new/i);
  });

  it("test_r10_all_of_them", async () => {
    const dir = await withChats(Array.from({ length: 230 }, (_, i): Talk => ({ id: `c${i}`, says: [`you: Fact: The user owns boat number ${i}`] })));
    const { env } = await madeUpClaude(dir, FACTS);
    await press("import chatgpt", dir, ["a", "y"], { env });
    expect(await facts(dir)).toHaveLength(230);
  });

  it("test_r7_an_answer_in_a_code_block_counts", async () => {
    const dir = await withChats(says("Fact: the user keeps bees"));
    const { env } = await madeUpClaude(dir, 'return "Here you go:\\n```json\\n" + JSON.stringify({ facts: [{ chat: "1", text: "Keeps bees", quote: "the user keeps bees", kind: "fact", private: false }] }) + "\\n```";');
    await press("import chatgpt", dir, ["y", "y"], { env });
    expect(await facts(dir)).toEqual(["Keeps bees"]);
  });

  it("test_c3_a_helper_that_gives_the_key_costs_too", async () => {
    const dir = await withChats(says("Fact: the user keeps bees"));
    await fill(dir, { "bin/claude": { run: '#!/bin/sh\necho "{\\"loggedIn\\":true,\\"authMethod\\":\\"api_key_helper\\",\\"apiProvider\\":\\"firstParty\\"}"\n' } });
    expect((await press("import chatgpt --yes", dir, [], { env: { PATH: `${dir}/bin:/usr/bin:/bin` } })).said).toMatch(/costs money/);
    const elsewhere = await madeUpClaude(dir, FACTS);
    const got = await press("import chatgpt", dir, ["n"], { env: { ...elsewhere.env, ANTHROPIC_BASE_URL: "https://gate.example.com/x", ANTHROPIC_AUTH_TOKEN: "y" } });
    expect(got.asked[0]?.question).toContain("gate.example.com");
  });
});

describe("R1: what stands in Downloads", () => {
  it("test_r1_folders_dead_links_and_damaged_files", async () => {
    const dir = await withChats(says("I prefer tea."));
    await mkdir(join(dir, "Downloads/repo.zip"));
    await symlink("nowhere", join(dir, "Downloads/dead.zip"));
    await writeFile(join(dir, "Downloads/newer.zip"), zipped({ "conversations.json": [talk({ id: "x", says: ["you: Hi."] })] }).slice(40));
    await utimes(join(dir, "Downloads/newer.zip"), new Date(Date.now() + 5000), new Date(Date.now() + 5000));
    const got = await press(NO_AI, dir, ["y"], { env: none });
    expect(got.said).toMatch(/newer\.zip.*damaged/);
    expect(await facts(dir)).toEqual(["I prefer tea."]);
  });

  it("test_r1_a_part_of_the_export_that_is_no_list_is_told", () => {
    const got = readChatGPTExport(zipped({ "conversations-000.json": [talk({ id: "x", says: ["you: Hi."] })], "conversations-001.json": { a: 1 } }));
    expect(got).toMatchObject({ skipped: 1 });
    expect(got.chats).toHaveLength(1);
  });

  it("test_r3_what_cannot_be_taken_is_counted", async () => {
    const dir = await home();
    const got = await press(`${NO_AI} --paste`, dir, [":- Loves The Secret Garden.\n- Likes to pin notes, uses a pin board.\n- Is building a tokenizer that counts each token.\n- My password is Hunter2secret99", "y"], { env: none });
    expect(await facts(dir)).toHaveLength(3);
    expect(got.said).toMatch(/1 line .*key/);
  });

  it("test_r1_the_request_itself_is_not_an_answer", async () => {
    const dir = await home();
    const desk = await madeUpDesktop(dir);
    const got = await press("import chatgpt", dir, ["m", "c", "n"], { env: desk.env });
    expect(got.said).toMatch(/still the request/);
  });
});

describe("R11 to R14: what's in Claude", () => {
  const TWO = says("I prefer metric units.", "I live in the city of Bergen.");
  const CHANGED = [...TWO, { id: "c2", says: ["you: I live in the city of Oslo."], date: "2026-06-01T00:00:00Z" }];

  it("test_r14_check_settles_only_what_was_sent", async () => {
    const texts = Array.from({ length: 150 }, (_, i) => `I prefer über${i} ${Array.from({ length: 2 + (i % 14) }, (_, n) => `słowo${i}x${n}`).join(" ")}.`);
    const dir = await withChats([{ id: "c1", says: texts.map((text) => `you: ${text}`) }]);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press(NO_AI, dir, ["y"], { env: none });
    await press(TO_CLAUDE, dir, ["y", "c", "n"], { env: desk.env });
    const got = await press("check --of claude-app", dir, ["d"], { env: desk.env });
    expect(got.said).toMatch(/Not sent yet/);
    expect(got.said).not.toMatch(/Claude's own answer|isn't there/);
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).not.toMatch(/nothing has changed/);
  });

  it("test_r13_a_replacement_that_claude_ignored_is_not_done", async () => {
    const dir = await withChats(TWO);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press(GO, dir, ["y", "c"], { env: desk.env });
    await download(dir, CHANGED, "later.zip");
    const ignores = await madeUpDesktop(dir, { answer: 'return "MEMORY START\\nI live in the city of Bergen.\\nMEMORY END";' }).catch(async () => desk);
    const got = await press(GO, dir, ["y", "c"], { env: ignores.env });
    expect(got.said).toMatch(/still .*Bergen/);
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).toMatch(/Oslo/);
  });

  it("test_r13_counts_what_is_there_and_what_is_gone_apart", () => {
    const got = whatArrived([{ gone: ["a"], old: "Likes rye bread" }, { gone: ["b"], add: { id: "b", text: "Lives in the city of Oslo", date: "" }, old: "Lives in the city of Bergen" }], "- The user likes rye bread a lot\n- Lives in the city of Oslo\n- Lives in the city of Bergen", []);
    expect(got.there.map((t) => t.add?.text)).toEqual(["Lives in the city of Oslo"]); // the other one isn't gone
    expect(got.lingering.map((l) => l.old)).toEqual(["Likes rye bread", "Lives in the city of Bergen"]);
  });

  it("test_r11_remember_and_forget_never_name_the_same_line", async () => {
    const dir = await withMemory({}, "Prefers tabs");
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press("port --from claude-code --to claude-app", dir, ["y", "c"], { env: desk.env });
    await fill(dir, { [`${memoryFolder(dir)}/me.md`]: about("Has a red kite at home") });
    await press("push", dir, ["c", "a", "y"], { env: desk.env });
    await download(dir, says("I prefer tabs."));
    await press(NO_AI, dir, ["y"], { env: none });
    expect(await facts(dir)).toContain("I prefer tabs.");
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).not.toMatch(/remove/);
  });

  it("test_r11_a_file_made_by_hand_can_be_checked_and_replaces_nothing", async () => {
    const dir = await withChats(TWO);
    const desk = await madeUpDesktop(dir);
    await press(NO_AI, dir, ["y"], { env: none });
    await fill(dir, { "notes.md": "mine" });
    await press(`${TO_CLAUDE} --file ${dir}/notes.md`, dir, [], { env: desk.env });
    expect(await readFile(join(dir, "notes.md"), "utf8")).toBe("mine");
    await press(`${TO_CLAUDE} --file ${dir}/new.md`, dir, [], { env: desk.env });
    await desk.copy("MEMORY START\nI prefer metric units.\nI live in the city of Bergen.\nMEMORY END");
    expect((await press("check --of claude-app", dir, ["c"], { env: desk.env })).said).toMatch(/2 of 2/);
  });

  it("test_r16_facts_that_were_not_on_the_list_are_shown_before_they_go", async () => {
    const dir = await withMemory({}, "Has an old secret");
    await press("push", dir, ["y"], { env: none });
    await download(dir, says("I prefer tea."));
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    const got = await press(GO, dir, ["y", "n"], { env: desk.env });
    expect(got.said).toMatch(/new .*Has an old secret/);
    expect(await desk.links()).toEqual([]);
    await download(dir, says("I prefer tea.", "I prefer rain."));
    expect((await press("port --from chatgpt --to claude-app --no-ai --dry-run", dir, [], { env: desk.env })).code).toBe(2);
  });

  it("test_r11_half_an_emoji_breaks_nothing", async () => {
    const dir = await withChats(says("I love pizza \ud83c a lot."));
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    expect((await press(GO, dir, ["y", "c"], { env: desk.env })).code).toBe(0);
  });

  it("test_r13_a_missing_fact_in_an_export_is_sent_again", async () => {
    const dir = await withChats(TWO);
    const desk = await madeUpDesktop(dir, { answer: ALL_THERE });
    await press(GO, dir, ["y", "c"], { env: desk.env });
    await writeFile(join(dir, "Downloads/claude-memory.zip"), zipped({ "memory/a.md": "- I prefer metric units.\n" }));
    const got = await press("check --of claude-app", dir, [], { env: desk.env });
    expect(got.said).toMatch(/isn't there: "I live/);
    expect(got.said).not.toMatch(/Claude's own answer/);
    expect((await press(`${TO_CLAUDE} --dry-run`, dir, [], { env: desk.env })).said).toMatch(/Bergen/);
  });
});

describe("R12: whole chats", () => {
  it("test_r12_no_file_is_replaced_and_nothing_goes_unsaid", async () => {
    const dir = await withChats([{ id: "a", title: "Bread rye", says: ["you: One."] }, { id: "b", title: "Bread? rye", says: ["you: Two."] }, { id: "c", title: "BREAD RYE", says: ["you: Three."] }]);
    const desk = await madeUpDesktop(dir);
    for (const n of ["1", "2", "3"]) await press("chats", dir, [`:${n}`, "y"], { env: desk.env });
    const folder = join(dir, "Downloads/hermitcrab-chats");
    const names = await readdir(folder);
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(3);
    expect((await Promise.all(names.map((name) => readFile(join(folder, name), "utf8")))).join("")).toMatch(/One[\s\S]*Two[\s\S]*Three|Two|Three/);
    const many = await withChats(Array.from({ length: 25 }, (_, i): Talk => ({ id: `m${i}`, title: `Bread ${i}`, says: ["you: x"] })));
    expect((await press("chats bread", many, ["y"], { env: desk.env })).said).toMatch(/5 .*left/);
    const alone = await press("chats --yes", many, [], { env: none, interactive: false });
    expect(alone.code).toBe(2);
    expect(await readdir(join(many, "Downloads/hermitcrab-chats"))).toHaveLength(20);
  });

  it("test_r12_a_chat_without_its_start_is_told", async () => {
    const dir = await home();
    const chat = talk({ id: "a", title: "Cut", says: ["you: One.", "you: Two."] });
    (chat.mapping as Record<string, { parent: string }>).m0!.parent = "gone";
    await fill(dir, { "e.json": JSON.stringify([chat]) });
    expect((await press(`chats cut --file ${dir}/out --export ${dir}/e.json`, dir, [], { env: none })).said).toMatch(/without (?:its|their) start/);
  });

  it("test_r12_odd_titles_make_usable_names", async () => {
    const chat = (title: string) => readChatGPTExport(JSON.stringify([talk({ id: "a", title, says: ["you: x"] })])).chats[0]!;
    for (const title of ["../../etc/passwd", "a/b\\c", "\ud835".repeat(40), "𝗕".repeat(80), "...", "con", "x\u202ey"]) {
      const { name } = await chatAsFile(chat(title));
      expect(name).not.toMatch(/[/\\]|\.\.|\u202e/);
      expect(name.isWellFormed()).toBe(true);
    }
  });
});

describe("the desktop", () => {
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

it("test_c1_the_state_holds_no_chat_text", async () => {
  const dir = await withChats(says("Zebra crossing talk.", "I prefer tea."));
  await press(NO_AI, dir, ["1", "l", "y"], { env: none });
  expect(await readdir(machine(dir))).toContain("chat-facts.json");
  expect(await readFile(join(machine(dir), "chat-facts.json"), "utf8")).not.toMatch(/Zebra/);
  expect(messageIn("claude://claude.ai/new?q=a")).toBe("a");
});
