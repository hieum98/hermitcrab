// Names of models in quotes, in code and in long lines.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { findMisfits } from "../../src/connectors/codex/misfits.ts";
import type { Contents } from "../../src/core/types.ts";

const contents = (more: Partial<Contents>): Contents => ({ setup: new Map(), keys: [], facts: [], clashes: [], version: { general: [], personal: [] }, ...more });
const MODELS = [{ name: "gpt-6-sol", about: "For everyday work" }, { name: "gpt-6-luna", about: "Fast and affordable" }];
const fixed = (line: string) => findMisfits(contents({ setup: new Map([["rules/a.md", { bytes: new TextEncoder().encode(`${line}\n`), executable: false }]]) }), MODELS, false)[0]?.fixes[0]?.to;

describe("real-setup, R2: a model's name in quotes or code", () => {
  it("test_r2_takes_the_bare_name_there_and_backticks_elsewhere", () => {
    const wanted = {
      'Web searches run on Sonnet (`model: "sonnet"`).': 'Web searches run on `gpt-6-luna` (`model: "gpt-6-luna"`).',
      "Always set `model: sonnet` for helpers.": "Always set `model: gpt-6-luna` for helpers.",
      'Start helpers with the model "sonnet" only.': 'Start helpers with the model "gpt-6-luna" only.',
      "Start helpers with model 'sonnet' only.": "Start helpers with model 'gpt-6-luna' only.",
      'Say "use Sonnet for this" to the helper.': 'Say "use gpt-6-luna for this" to the helper.',
      "Use Sonnet for searches.": "Use `gpt-6-luna` for searches.",
      "It's Sam's rule: use Sonnet for the team's searches.": "It's Sam's rule: use `gpt-6-luna` for the team's searches.",
    };
    expect(Object.fromEntries(Object.keys(wanted).map((line) => [line, fixed(line)]))).toEqual(wanted);
  });

  it("test_r2_property_code_spans_keep_their_backticks", async () => {
    const plain = fc.constantFrom("use Sonnet for tests", "ask a Sonnet agent", "keep it short", "it's fine");
    const code = fc.constantFrom("model: sonnet", 'model: "sonnet"', "run --model=x", "claude-sonnet-5-6", "a sonnet agent");
    const swap = (text: string, to: string) => text.replace(/claude-sonnet-5-6|sonnet/gi, to);
    await fc.assert(fc.property(fc.array(fc.tuple(plain, code), { minLength: 1, maxLength: 4 }), (parts) => {
      const line = parts.map(([p, c]) => `${p}, \`${c}\``).join(" and ");
      fc.pre(/sonnet/i.test(line));
      expect(fixed(line)).toBe(parts.map(([p, c]) => `${swap(p, "`gpt-6-luna`")}, \`${swap(c, "gpt-6-luna")}\``).join(" and "));
    }), { seed: 28, numRuns: 200 });
  });
});

describe("real-setup, R2: quotes and code, once more", () => {
  const MODELS = [{ name: "gpt-6-sol", about: "For everyday work" }, { name: "gpt-6-luna", about: "Fast and affordable" }];
  const fixed = (line: string) => findMisfits({ setup: new Map([["rules/a.md", { bytes: new TextEncoder().encode(`${line}\n`), executable: false }]]), facts: [] }, MODELS, false)[0]?.fixes[0]?.to;

  it("test_r2_every_kind_of_quote_and_code_span", () => {
    const wanted = {
      "Set ``model: sonnet`` for helpers.": "Set ``model: gpt-6-luna`` for helpers.",
      "Say “use Sonnet for this” to it.": "Say “use gpt-6-luna for this” to it.",
      "Say ‘use Sonnet for this’ to it.": "Say ‘use gpt-6-luna for this’ to it.",
      "Say 'use Sonnet for this' to it.": "Say 'use gpt-6-luna for this' to it.",
      "`use Sonnet and WebSearch`": "`use gpt-6-luna and web search`",
      "`Use MultiEdit with sonnet`": "`Use apply_patch with gpt-6-luna`",
      "Run `WebSearch now`, then use Sonnet.": "Run `web search now`, then use `gpt-6-luna`.",
      "Take `MultiEdit` and use Sonnet.": "Take `apply_patch` and use `gpt-6-luna`.",
      "The 24\" screen: use Sonnet, not the 27\" one.": "The 24\" screen: use `gpt-6-luna`, not the 27\" one.",
      "The users' rule: use Sonnet for the teams' work.": "The users' rule: use `gpt-6-luna` for the teams' work.",
      "**use Sonnet**": "**use `gpt-6-luna`**",
    };
    expect(Object.fromEntries(Object.keys(wanted).map((line) => [line, fixed(line)]))).toEqual(wanted);
  });
});

describe("real-setup, R2: long lines", () => {
  it("test_r2_a_very_long_line_does_not_take_long", () => {
    const MODELS = [{ name: "gpt-6-luna", about: "Fast and affordable" }];
    const start = process.cpuUsage();
    for (const line of ["`use Sonnet`, ".repeat(3000), "use Sonnet 'a ".repeat(3000), "` use Sonnet `` ".repeat(2000), "use WebSearch and \"use Sonnet ".repeat(1500)]) findMisfits({ setup: new Map([["rules/a.md", { bytes: new TextEncoder().encode(`${line}\n`), executable: false }]]), facts: [] }, MODELS, false);
    const { user, system } = process.cpuUsage(start);
    expect((user + system) / 1000).toBeLessThan(5000);
  });
});
