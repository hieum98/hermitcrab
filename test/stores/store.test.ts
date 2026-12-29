import * as fc from "fast-check";
import { chmod, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Contents, Fact, SetupEntry } from "../../src/core/types.ts";
import { localStore } from "../../src/stores/local.ts";
import { home, snapshot, text } from "../helpers/homes.ts";

const entry = (t: string, executable = false): SetupEntry => ({ bytes: new TextEncoder().encode(t), executable });
const fact = (id: string, t: string, more: Partial<Fact> = {}): Fact => ({ id, text: t, kind: "fact", scope: "all", home: "personal", status: "active", sources: [{ ai: "claude-code", ref: "a#0", date: "2026-12-22" }], approved: "2026-12-22", updated: "2026-12-22", replaces: [], ...more });
const contents = (files: Record<string, string>, facts: Fact[] = []): Pick<Contents, "setup" | "keys" | "facts"> => ({ setup: new Map(Object.entries(files).map(([k, v]) => [k, entry(v)])), keys: [{ name: "GITHUB_TOKEN", usedBy: "gh" }], facts });
const plain = (c: Pick<Contents, "setup" | "keys" | "facts">) => ({ setup: [...c.setup].map(([k, e]) => [k, text(e.bytes), e.executable]).sort(), keys: c.keys, facts: [...c.facts].sort((a, b) => (a.id < b.id ? -1 : 1)) });
const empty = { general: [], personal: [] };
const failure = async (fn: () => Promise<unknown>) => fn().then(() => null, (error: Error & { code?: string }) => error);

describe("claude-code-to-codex, R20: the local store", () => {
  it("test_r20_reading_gives_back_what_was_saved", async () => {
    const store = localStore(await home());
    expect(plain(await store.read())).toEqual({ setup: [], keys: [], facts: [] });
    const saved = { ...contents({ "rules/CLAUDE.md": "Hi\n" }, [fact("1", "Likes tea")]), setup: new Map([["skills/a/run.sh", entry("echo\n", true)], ["rules/x.md", { bytes: new Uint8Array([0, 255, 10]), executable: false }]]) };
    const version = await store.write(saved, empty);
    const got = await store.read();
    expect(got.setup).toEqual(saved.setup);
    expect(got.facts).toEqual(saved.facts);
    expect(got.version).toEqual(version);
    expect(got.clashes).toEqual([]);
  });

  it("test_r20_personal_and_general_stay_in_their_own_folders", async () => {
    const dir = await home();
    await localStore(dir).write(contents({ "rules/a.md": "SETUPTEXT" }, [fact("1", "PERSONALTEXT"), fact("2", "LESSONTEXT", { kind: "lesson", home: "general" })]), empty);
    const where = async (words: string) => {
      const hits: string[] = [];
      for (const path of Object.keys(await snapshot(dir))) if ((await readFile(join(dir, path), "utf8")).includes(words)) hits.push(path.split("/")[0] ?? "");
      return [...new Set(hits)];
    };
    expect(await where("SETUPTEXT")).toEqual(["general"]);
    expect(await where("LESSONTEXT")).toEqual(["general"]);
    expect(await where("PERSONALTEXT")).toEqual(["personal"]);
  });

  it("test_r20_only_the_user_can_read_it", async () => {
    const dir = await home();
    await localStore(join(dir, "store")).write(contents({ "rules/a.md": "x" }, [fact("1", "y")]), empty);
    const walk = async (path: string): Promise<void> => {
      const info = await stat(path);
      expect(info.mode & 0o077).toBe(0);
      if (info.isDirectory()) for (const name of await readdir(path)) await walk(join(path, name));
    };
    await walk(join(dir, "store"));
    expect((await readdir(join(dir, "store"))).sort()).toEqual(["general", "personal"]);
  });

  it("test_r20_a_save_never_changes_an_old_snapshot", async () => {
    const dir = await home();
    const store = localStore(dir);
    const one = await store.write(contents({ "rules/a.md": "1" }, [fact("1", "A")]), empty);
    const before = await snapshot(dir);
    const two = await store.write(contents({ "rules/a.md": "2" }, [fact("1", "B")]), one);
    const after = await snapshot(dir);
    for (const [path, hash] of Object.entries(before)) expect(after[path]).toBe(hash);
    const old = await store.readAt(one);
    expect(old).not.toBeNull();
    expect(plain(old as Contents)).toEqual(plain(contents({ "rules/a.md": "1" }, [fact("1", "A")])));
    expect((await store.read()).version).toEqual(two);
  });

  it("test_r20_saving_the_same_again_adds_nothing", async () => {
    const dir = await home();
    const store = localStore(dir);
    const one = await store.write(contents({ "rules/a.md": "1" }, [fact("1", "A")]), empty);
    const before = await snapshot(dir);
    expect(one.general).toHaveLength(1);
    expect(await store.write(contents({ "rules/a.md": "1" }, [fact("1", "A")]), one)).toEqual(one);
    expect(await snapshot(dir)).toEqual(before);
  });

  it("test_r20_only_the_half_that_changed_gets_a_snapshot", async () => {
    const store = localStore(await home());
    const one = await store.write(contents({ "rules/a.md": "1" }, [fact("1", "A")]), empty);
    const two = await store.write(contents({ "rules/a.md": "1" }, [fact("1", "B")]), one);
    expect(two.general).toEqual(one.general);
    expect(two.personal).not.toEqual(one.personal);
  });

  it("test_r20_two_saves_from_the_same_version_both_survive", async () => {
    const store = localStore(await home());
    const base = await store.write(contents({ "rules/a.md": "a", "rules/b.md": "b", "rules/gone.md": "g" }, [fact("1", "One")]), empty);
    await store.write(contents({ "rules/a.md": "A here", "rules/b.md": "b", "rules/gone.md": "g", "rules/n1.md": "n1" }, [fact("1", "One"), fact("2", "Two")]), base);
    await store.write(contents({ "rules/a.md": "a", "rules/b.md": "B there", "rules/n2.md": "n2" }, [fact("1", "One", { status: "retired", updated: "2026-12-23" }), fact("3", "Three")]), base);
    const got = await store.read();
    expect(got.version.general).toHaveLength(2);
    expect(plain(got).setup.map(([k, t]) => [k, t])).toEqual([["rules/a.md", "A here"], ["rules/b.md", "B there"], ["rules/n1.md", "n1"], ["rules/n2.md", "n2"]]);
    expect(got.facts.map((f) => [f.id, f.status]).sort()).toEqual([["1", "retired"], ["2", "active"], ["3", "active"]]);
    expect(got.clashes).toEqual([]);
    const joined = await store.write(got, got.version);
    expect(joined.general).toHaveLength(1);
    expect((await store.read()).version).toEqual(joined);
  });

  it("test_r20_two_saves_that_disagree_come_back_as_a_clash", async () => {
    const store = localStore(await home());
    const base = await store.write(contents({ "rules/a.md": "a" }), empty);
    await store.write(contents({ "rules/a.md": "one" }), base);
    await store.write(contents({ "rules/a.md": "two" }), base);
    const got = await store.read();
    expect(got.clashes.map((c) => [c.path, c.versions.map((v) => text(v?.bytes)).sort()])).toEqual([["rules/a.md", ["one", "two"]]]);
    expect(text(got.setup.get("rules/a.md")?.bytes)).toBe(text(got.clashes[0]?.versions[0]?.bytes));
  });

  it.each(["/etc/passwd", "../out.md", "rules/../../x", "C:\\x", "rules\\..\\..\\x", "", "rules//x", "./x"])("test_r20_an_unsafe_path_is_refused: %s", async (path) => {
    const dir = await home();
    const store = localStore(join(dir, "store"));
    expect((await failure(() => store.write(contents({ [path]: "x" }), empty)))?.code).toBe("unsafe-path");
    await store.write(contents({ "rules/ok.md": "x" }), empty);
    const [name = ""] = (await readdir(join(dir, "store/general/snapshots")));
    const file = join(dir, "store/general/snapshots", name);
    await writeFile(file, (await readFile(file, "utf8")).replaceAll('"rules/ok.md"', JSON.stringify(path)));
    expect((await failure(() => store.read()))?.code).toMatch(/unsafe-path|damaged/);
  });

  it("test_r16_a_damaged_store_file_stops_everything", async () => {
    const dir = await home();
    const store = localStore(dir);
    await store.write(contents({ "rules/a.md": "some words" }, [fact("1", "A")]), empty);
    for (const path of Object.keys(await snapshot(dir))) {
      const file = join(dir, path);
      const whole = await readFile(file);
      await chmod(file, 0o600);
      await writeFile(file, whole.subarray(0, Math.floor(whole.length / 2)));
      const error = await failure(() => store.read());
      expect([path, error?.code]).toEqual([path, "damaged"]);
      expect(error?.message).toMatch(/nothing was changed/i);
      await writeFile(file, whole);
    }
    expect((await store.read()).facts).toHaveLength(1);
  });

  it("test_r20_property_any_contents_come_back", async () => {
    const files = fc.dictionary(fc.stringMatching(/^[a-z]{1,5}\/[a-zA-Z0-9 ._é-]{1,8}x$/), fc.uint8Array({ maxLength: 30 }), { noNullPrototype: true, maxKeys: 4 });
    await fc.assert(fc.asyncProperty(files, fc.array(fc.string(), { maxLength: 3 }), async (f, t) => {
      const store = localStore(await home());
      const saved = { setup: new Map(Object.entries(f).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, bytes]) => [k, { bytes: new Uint8Array(bytes), executable: bytes.length % 2 === 0 }])), keys: [], facts: t.map((x, i) => fact(String(i), x)) };
      await store.write(saved, empty);
      const got = await store.read();
      expect([...got.setup].map(([k, e]) => [k, [...e.bytes], e.executable])).toEqual([...saved.setup].map(([k, e]) => [k, [...e.bytes], e.executable]));
      expect(got.facts).toEqual(saved.facts);
    }), { seed: 6, numRuns: 40 });
  });
});
