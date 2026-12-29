// Two computers that save to one store.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Contents, Fact, SetupEntry } from "../../src/core/types.ts";
import { localStore } from "../../src/stores/local.ts";
import { home, sha, text } from "../helpers/homes.ts";

const entry = (t: string): SetupEntry => ({ bytes: new TextEncoder().encode(t), executable: false });
const src = (ref: string) => ({ ai: "claude-code", ref, date: "2026-12-22" });
const fact = (id: string, t: string, more: Partial<Fact> = {}): Fact => ({ id, text: t, kind: "preference", scope: "all", home: "personal", status: "active", sources: [src("a.md#0")], approved: "2026-12-22", updated: "2026-12-22", replaces: [], ...more });
const contents = (files: Record<string, string>, facts: Fact[] = []): Pick<Contents, "setup" | "keys" | "facts"> => ({ setup: new Map(Object.entries(files).map(([k, v]) => [k, entry(v)])), keys: [], facts });
const none = { general: [], personal: [] };
const failure = async (fn: () => Promise<unknown>) => fn().then(() => null, (error: Error & { code?: string }) => error);

describe("claude-code-to-codex, G1 and G2: two computers save facts", () => {
  it("test_r20_an_edit_on_one_side_survives", async () => {
    const store = localStore(await home());
    const base = await store.write(contents({}, [fact("1", "Works at A")]), none);
    await store.write(contents({}, [fact("1", "Works at B")]), base);
    await store.write(contents({}, [fact("1", "Works at A"), fact("2", "Likes tea")]), base);
    const got = await store.read();
    expect(got.facts.map((f) => f.text)).toEqual(["Works at B", "Likes tea"]);
    expect(got.factClashes ?? []).toEqual([]);
  });

  it("test_r20_two_edits_of_one_fact_come_back_as_a_clash", async () => {
    const store = localStore(await home());
    const base = await store.write(contents({}, [fact("1", "Works at A")]), none);
    await store.write(contents({}, [fact("1", "Works at B")]), base);
    await store.write(contents({}, [fact("1", "Works at C")]), base);
    expect((await store.read()).factClashes?.map((c) => c.map((f) => f.text).sort())).toEqual([["Works at B", "Works at C"]]);
  });

  it("test_r20_a_lesson_made_personal_does_not_come_back", async () => {
    const dir = await home();
    const store = localStore(dir);
    const lesson = fact("1", "LESSONTEXT", { kind: "lesson", home: "general" });
    const base = await store.write(contents({ "rules/a.md": "a" }, [lesson]), none);
    await store.write(contents({ "rules/a.md": "a" }, [{ ...lesson, home: "personal" }]), base);
    await store.write(contents({ "rules/a.md": "b" }, [lesson]), base);
    const got = await store.read();
    expect(got.facts.map((f) => [f.id, f.home])).toEqual([["1", "personal"]]);
    const version = await store.write(got, got.version);
    expect(await readFile(join(dir, "general/snapshots", `${version.general[0]}.json`), "utf8")).not.toContain("LESSONTEXT");
  });
});

describe("claude-code-to-codex, G7, G8, G13: the store", () => {
  it("test_r20_saving_again_repairs_a_damaged_content_file", async () => {
    const dir = await home();
    const store = localStore(dir);
    const one = await store.write(contents({ "rules/a.md": "same words" }), none);
    const file = join(dir, "general/files", sha("same words"));
    await writeFile(file, "SAME WORDS");
    expect((await failure(() => store.read()))?.code).toBe("damaged");
    await store.write(contents({ "rules/a.md": "same words", "rules/b.md": "b" }), one);
    expect(text((await store.read()).setup.get("rules/a.md")?.bytes)).toBe("same words");
  });

  it("test_r16_one_changed_byte_in_a_snapshot_is_noticed", async () => {
    const dir = await home();
    const store = localStore(dir);
    await store.write(contents({}, [fact("1", "Likes banana")]), none);
    const [name = ""] = await readdir(join(dir, "personal/snapshots"));
    const file = join(dir, "personal/snapshots", name);
    const good = await readFile(file);
    const at = good.indexOf("banana");
    for (const byte of [0xff, "f".charCodeAt(0)]) {
      const bad = Buffer.from(good);
      bad[at] = byte;
      await writeFile(file, bad);
      expect((await failure(() => store.read()))?.code).toBe("damaged");
    }
  });

  it("test_r20_three_latest_snapshots_join_on_the_nearest_parent", async () => {
    const store = localStore(await home());
    const base = await store.write(contents({ "rules/a.md": "1", "rules/gone.md": "g" }), none);
    await store.write(contents({ "rules/a.md": "1", "rules/gone.md": "g", "rules/x.md": "x" }), base);
    const later = await store.write(contents({ "rules/a.md": "2" }), base);
    await store.write(contents({ "rules/a.md": "2", "rules/y.md": "y" }), later);
    await store.write(contents({ "rules/a.md": "3" }), later);
    const got = await store.read();
    expect(got.version.general).toHaveLength(3);
    expect([...got.setup].map(([k, e]) => [k, text(e.bytes)])).toEqual([["rules/a.md", "3"], ["rules/x.md", "x"], ["rules/y.md", "y"]]);
    expect(got.clashes).toEqual([]);
  });
});
