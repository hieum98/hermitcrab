import type { Fact, Found, Source } from "./types.ts";

/** A text in the form used for comparing only. What gets saved is always the user's own text. */
export const tidy = (text: string): string =>
  text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim().replace(/[.!?…,;:\s]+$/u, "").replace(/^(?:i|the user|user)\s+/, "");

/** Words for telling whether two texts are close. "prefer" and "prefers" count as one word. */
const words = (text: string): string[] =>
  text.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{N}_-]+/u).filter(Boolean).map((word) => (word.length > 3 ? word.replace(/(?<!s)s$/, "") : word));
const SUBJECT = new Set(["i", "the", "user"]);
const content = (text: string): string[] => words(text).filter((word) => !SUBJECT.has(word));

/** Whether a user should see two texts side by side: nearly the same, or a short text with one word swapped. */
const areClose = (a: string, b: string): number => closeness(shapeOf(a), shapeOf(b));

/** A text taken apart once, for comparing it with many. */
export interface Shape {
  words: string[];
  /** With "I" and "the user" in it. */
  length: number;
  /** What's neither a letter, a number nor punctuation: "C#" isn't "C++", and one emoji isn't another. */
  signs: string;
  /** Without the words that say whether something is liked. */
  topic: string;
}
export const shapeOf = (text: string): Shape => {
  const all = content(text);
  return { words: all, length: words(text).length, signs: text.normalize("NFKC").replace(/[\p{L}\p{N}\p{M}\s.,;:!?'"’‘“”()[\]{}*_`/\\-]+/gu, ""), topic: all.filter((word) => !STANCE.has(word)).join(" ") };
};
/** "I like coffee" and "I don't like coffee" are about the same. */
const STANCE = new Set(["like", "love", "enjoy", "prefer", "hate", "dislike", "want", "not", "no", "never", "don", "doesn", "didn", "isn", "aren", "won", "t", "do", "doe", "does", "really", "always", "longer", "any", "anymore"]);

/** 1 for the same words, a little less for close ones, and 0 for anything else. */
export function closeness(a: Shape, b: Shape): number {
  const [x, y] = [a.words, b.words];
  if (x.length > 0 && x.join(" ") === y.join(" ")) return a.signs === b.signs ? 1 : 0.99;
  if (a.topic && a.topic === b.topic && a.topic !== x.join(" ") && b.topic !== y.join(" ")) return 0.95;
  // An answer below 1 keeps two texts apart, also when the shorter one stands in the longer one as a whole.
  const share = Math.min(overlap(x, y), 0.99);
  if (a.length >= 4 && b.length >= 4) return share >= SIMILAR ? share : 0;
  return x.length >= 3 && x.length === y.length && x.filter((word, i) => word !== y[i]).length === 1 ? share : 0;
}

/** How much of the shorter text's words also stand in the longer one, from 0 to 1. */
function overlap(a: string[], b: string[]): number {
  const [short, long] = a.length <= b.length ? [a, [...b]] : [b, [...a]];
  let shared = 0;
  for (const word of short) {
    const at = long.indexOf(word);
    if (at >= 0) {
      long.splice(at, 1);
      shared++;
    }
  }
  return short.length > 0 ? shared / short.length : 0;
}

const SIMILAR = 0.8;
/** An edited line that moved within its file still shares at least half its words. */
const MOVED = 0.5;

export interface Matched {
  /** Rejected before, so not shown again. */
  hidden: Found[];
  /** Already saved: only a new place to remember. */
  same: { fact: Fact; found: Found }[];
  /** The same place says something new. */
  updates: { fact: Fact; found: Found }[];
  /** Close to a saved fact: the user looks at both. */
  pairs: { fact: Fact; found: Found }[];
  fresh: Found[];
  /** Every file it came from was read, and none of them has it any more. */
  gone: Fact[];
}

/** What a fact says, with the heading that belongs to it. */
export const say = (fact: Pick<Fact, "text" | "under">) => (fact.under ? `${fact.under}: ${fact.text}` : fact.text);

const fileOf = (ref: string) => ref.replace(/#[^#]*$/, "");

/** Without better knowledge: the files that gave at least one fact. */
function readWith(found: Found[]): (source: Source) => boolean {
  const files = new Set(found.map((item) => `${item.source.ai}\n${fileOf(item.source.ref)}`));
  return (source) => files.has(`${source.ai}\n${fileOf(source.ref)}`);
}

/**
 * Compares what was just collected with what's saved. The first rule that fits wins.
 * `wasRead` says whether the file a fact came from was looked at this time, also when it's gone by now.
 */
export function matchFacts(found: Found[], saved: Fact[], wasRead: (source: Source) => boolean = readWith(found)): Matched {
  const got: Matched = { hidden: [], same: [], updates: [], pairs: [], fresh: [], gone: [] };
  const seen = new Set<string>();
  // What holds everywhere needs no second record for one project.
  const everywhere = new Set(found.filter((item) => item.scope === "all").map((item) => tidy(say(item))));
  const once = found.filter((item) => {
    if (item.scope !== "all" && everywhere.has(tidy(say(item)))) return false;
    const key = `${item.scope}\n${tidy(say(item))}`;
    return !seen.has(key) && seen.add(key);
  });
  const active = saved.filter((fact) => fact.status === "active");
  const reaches = (fact: Fact, item: Found) => fact.scope === item.scope || fact.scope === "all";

  // Exact texts first, so that a line that only moved isn't taken for an edit of another.
  const settled = new Set<Fact>();
  const rest: Found[] = [];
  for (const item of once) {
    const text = tidy(say(item));
    const rejected = saved.find((fact) => fact.status === "rejected" && reaches(fact, item) && tidy(say(fact)) === text);
    const alike = active.filter((fact) => reaches(fact, item) && tidy(say(fact)) === text);
    const same = alike.find((fact) => fact.scope === item.scope) ?? alike[0];
    if (rejected) got.hidden.push(item);
    else if (same) {
      got.same.push({ fact: same, found: item });
      settled.add(same);
    } else rest.push(item);
  }

  const open = active.filter((fact) => !settled.has(fact) && fact.sources.some(wasRead));
  const candidates = rest.flatMap((item) => open.map((fact) => {
    const place = fact.sources.find((s) => s.ai === item.source.ai && fileOf(s.ref) === fileOf(item.source.ref));
    const share = place ? overlap(content(say(fact)), content(say(item))) : 0;
    return { item, fact, fits: place !== undefined && (place.ref === item.source.ref || share >= MOVED), score: share + (place?.ref === item.source.ref ? 0.25 : 0) };
  })).filter((c) => c.fits).sort((a, b) => b.score - a.score);
  const updated = new Set<Found>();
  for (const { item, fact } of candidates) {
    if (updated.has(item) || settled.has(fact)) continue;
    got.updates.push({ fact, found: item });
    updated.add(item);
    settled.add(fact);
  }

  for (const item of rest.filter((r) => !updated.has(r))) {
    const near = active
      .filter((fact) => fact.kind === item.kind && reaches(fact, item))
      .map((fact) => ({ fact, share: areClose(say(item), say(fact)) }))
      .sort((a, b) => b.share - a.share)[0];
    if (near && near.share > 0) got.pairs.push({ fact: near.fact, found: item });
    else got.fresh.push(item);
  }
  got.gone = open.filter((fact) => !settled.has(fact) && fact.sources.every(wasRead));
  return got;
}
