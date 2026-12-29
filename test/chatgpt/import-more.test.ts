// From an export to facts, in odd situations.
import { mkdir, readdir, readFile, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { partsOf } from "../../src/connectors/chatgpt/facts.ts";
import { factsFromList, isPrivate } from "../../src/connectors/chatgpt/rules.ts";
import { readChatGPTExport } from "../../src/connectors/chatgpt/zip.ts";
import { whatArrived } from "../../src/connectors/claude-app/arrived.ts";
import { takeOutKeys } from "../../src/guard/scanner.ts";
import { download, madeUpClaude, talk, type Talk, withChats, zipped } from "../helpers/chats.ts";
import { facts, machine, saved, withMemory } from "../helpers/cli.ts";
import { madeUpDesktop, messageIn } from "../helpers/desktop.ts";
import { fill, home, KEY } from "../helpers/homes.ts";
import { press } from "../helpers/press.ts";

const says = (...lines: string[]): Talk[] => [{ id: "c1", title: "Talk", says: lines.map((line) => `you: ${line}`) }];
const NO_AI = "import chatgpt --no-ai";
const none = { PATH: "/usr/bin:/bin" };
const FACTS = `return { facts: chats.flatMap((c) => [...c.text.matchAll(/Fact: (.+)/g)].map((m) => ({ chat: c.id, text: m[1], quote: m[1], kind: "fact", private: false }))) };`;

describe("chat-sync, R5: keys", () => {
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

describe("chat-sync, R8: private", () => {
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

describe("chat-sync, R9: the same, close, and against each other", () => {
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

describe("chat-sync, R2 and R8: again and later", () => {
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

describe("chat-sync, R10: an AI that doesn't help", () => {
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

describe("chat-sync, R1: what stands in Downloads", () => {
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

it("test_c1_the_state_holds_no_chat_text", async () => {
  const dir = await withChats(says("Zebra crossing talk.", "I prefer tea."));
  await press(NO_AI, dir, ["1", "l", "y"], { env: none });
  expect(await readdir(machine(dir))).toContain("chat-facts.json");
  expect(await readFile(join(machine(dir), "chat-facts.json"), "utf8")).not.toMatch(/Zebra/);
  expect(messageIn("claude://claude.ai/new?q=a")).toBe("a");
});
