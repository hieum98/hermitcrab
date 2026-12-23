// Copied from foxpack (MIT, see NOTICE) and changed for Hermitcrab.
// Facts from what the user said, without any AI: a short list of sentence patterns ("I prefer...", "call me...",
// "my sister is..."). A person looks at every one before it's saved.
import type { Kind as AnyKind } from "../../core/types.ts";
import type { Chat, ChatExport } from "./types.ts";

type Kind = Extract<AnyKind, "fact" | "preference" | "person" | "project">;

/** Something the user said about themselves in a chat. */
export interface ChatFact {
  text: string;
  kind: AnyKind;
  chat: string;
  title: string;
  /** The day it was said, or "" when the export doesn't tell. */
  date: string;
  /** The user's exact words. */
  quote: string;
  /** About health, money, belief or other people. */
  isPrivate: boolean;
}

/** A user turn longer than this is most likely pasted text, not the user's own words. */
const MAX_TURN_CHARS = 4000;
const MIN_CHARS = 8;
const MAX_CHARS = 200;
const MAX_SAVED_CHARS = 500;

const I_AM = String.raw`i(?:'m| am)`;
const RELATION = String.raw`(?:wife|husband|partner|spouse|girlfriend|boyfriend|fianc[eé]e?|son|daughter|kids?|children|child|baby|mom|mum|mother|dad|father|parents|brother|sister|sibling|grandma|grandmother|grandpa|grandfather|aunt|uncle|cousin|niece|nephew|(?:best )?friend|roommate|boss|manager|colleague|co-?worker|co-?founder|teammate|dog|cat|pet)`;
const re = (source: string) => new RegExp(source, "i");

// First match wins, so the narrow patterns come first.
const PATTERNS: [Kind, number, RegExp][] = [
  ["fact", 0.9, re(String.raw`^(?:you can |please )?call me\s+\S`)],
  ["fact", 0.9, re(String.raw`^my name is\s+\S`)],
  ["fact", 0.9, re(String.raw`^${I_AM}\s+(?:\w+\s+)?allergic to\s+\S`)],
  ["fact", 0.9, re(String.raw`^i have an?\s+(?:\w+\s+)?allerg(?:y|ies) to\s+\S`)],
  ["preference", 0.8, re(String.raw`^i(?:'d| would)?\s+(?:really\s+|usually\s+|always\s+)?prefer\s+\S`)],
  ["preference", 0.8, re(String.raw`^i(?:'d| would) rather\s+\S`)],
  ["preference", 0.8, re(String.raw`^my fav(?:ou?rite|e)\s+[\w ]{1,30}?\s+(?:is|are)\s+\S`)],
  ["preference", 0.7, re(String.raw`^${I_AM}\s+an?\s+(?:big |huge )?fan of\s+\S`)],
  ["person", 0.75, re(String.raw`^my\s+${RELATION}(?:'s name)?\s+(?:is|'s)\s+(?:called\s+|named\s+)?\S`)],
  ["person", 0.6, re(String.raw`^my\s+${RELATION}\s+(?:\w+\s+)?(?:lives|works|has|loves|likes|hates|was|studies|plays)\b`)],
  ["project", 0.65, re(String.raw`^${I_AM}\s+(?:currently\s+)?(?:working on|building|writing|developing|making|launching|starting)\s+\S`)],
  ["project", 0.65, re(String.raw`^my\s+(?:side\s+)?(?:project|startup|company|app|thesis|book|business|podcast|channel|blog|product)\b.*\b(?:is|'s|called|named)\b`)],
  ["preference", 0.6, re(String.raw`^i\s+(?:really\s+)?(?:love|like|enjoy|hate|dislike|adore|can't stand|cannot stand|don't like|do not like)\s+(?!(?:it|that|this|these|those|your|you|how|what|when|the idea)\b)\S`)],
  ["preference", 0.6, re(String.raw`^i\s+(?:always|never|usually)\s+\S`)],
  ["fact", 0.7, re(String.raw`^${I_AM}\s+an?\s+(?!(?:bit|little|lot)\b)\S`)],
  ["fact", 0.7, re(String.raw`^${I_AM}\s+\d{1,3}\s*(?:years old|yo)\b`)],
  ["fact", 0.7, re(String.raw`^${I_AM}\s+(?:from|based in)\s+\S`)],
  ["fact", 0.7, re(String.raw`^i\s+(?:live|work|study|grew up)\s+(?:in|at|for|near)\s+\S`)],
  ["fact", 0.7, re(String.raw`^${I_AM}\s+(?:vegan|vegetarian|pescatarian|gluten-free|lactose intolerant|diabetic|left-handed|married|single|divorced|pregnant|retired|deaf|blind|colou?rblind)\b`)],
  ["fact", 0.4, re(String.raw`^my\s+(?!(?:code|function|script|query|prompt|question|problem|issue|error|bug|output|input|file|test|example|text|essay|message|draft|request|answer|point|guess|idea|understanding)\b)[\w ]{1,30}?\s+(?:is|are)\s+\S`)],
];

// "Also, ", "btw ", "oh and " in front of a sentence.
const FILLER = /^(?:also|btw|by the way|fyi|oh|and|but|well|ok|okay|so|note|just so you know|for context|hi|hello|hey)\b[,:]?\s*/i;
// Questions, conditions and role play are not facts about the user (X2).
const NOT_A_FACT = /^(?:if|when|whenever|pretend|imagine|suppose|let's say|lets say|what if|act as|you are|as if|in this story)\b|\b(?:pretend|role-?play|imagine that)\b/i;
// Never a candidate: secrets, and digit runs such as card or phone numbers (X3).
const SECRET = /\b(?:password|passcode|passwd|pin|ssn|social security|credit card|card number|cvv|api ?key|token|secret|private key|seed phrase|recovery phrase|bank account|routing number|account number)\b|\d{6,}|(?:\d[ -]?){9,}/i;

/** The kind of a saved memory, from its words. */
export function classify(text: string): Kind {
  const t = text.toLowerCase();
  if (new RegExp(String.raw`\b${RELATION}\b`).test(t) && !/\bmy (?:own )?(?:dog|cat|pet) (?:food|bed)\b/.test(t)) return "person";
  if (/\b(?:working on|building|developing|launching|project|startup|thesis|side project)\b/.test(t)) return "project";
  if (/\b(?:prefer|prefers|preferred|likes?|loves?|enjoys?|hates?|dislikes?|favou?rite|rather|always|never|wants?)\b/.test(t)) return "preference";
  return "fact";
}

/** A sentence of a user turn, and where it is in the turn's text: `text.slice(start, end)`. */
interface Span {
  sentence: string;
  start: number;
  end: number;
}

/** Replaces each match with one space, and keeps for each character left its index in the text. */
function strip(text: string, at: readonly number[], pattern: RegExp): [string, number[]] {
  let out = "";
  const map: number[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    out += `${text.slice(last, match.index)} `;
    map.push(...at.slice(last, match.index), at[match.index] ?? 0);
    last = match.index + match[0].length;
  }
  map.push(...at.slice(last));
  return [out + text.slice(last), map];
}

/** Sentences of one user turn, with code removed (X4), and their spans in the turn. */
function spans(text: string): Span[] {
  if (text.length > MAX_TURN_CHARS) return [];
  let [prose, at] = strip(text, Array.from({ length: text.length }, (_, i) => i), /```[\s\S]*?(?:```|$)/g);
  [prose, at] = strip(prose, at, /`[^`\n]*`/g);
  prose = prose.replace(/[’‘]/g, "'"); // one character for one
  const found: Span[] = [];
  const add = (from: number, to: number) => {
    const raw = prose.slice(from, to);
    const sentence = raw.trim();
    const first = from + raw.length - raw.trimStart().length;
    if (sentence) found.push({ sentence, start: at[first] ?? 0, end: (at[first + sentence.length - 1] ?? 0) + 1 });
  };
  let from = 0;
  for (const gap of prose.matchAll(/(?<=[.!?])\s+|\n+/g)) {
    add(from, gap.index);
    from = gap.index + gap[0].length;
  }
  add(from, prose.length);
  return found;
}

const sentences = (text: string) => spans(text).map((s) => s.sentence);

function asCandidate(sentence: string): { text: string; kind: Kind; base: number } | null {
  let s = sentence.replace(/^["'([]+|["')\]]+$/g, "");
  for (let i = 0; i < 3 && FILLER.test(s); i++) s = s.replace(FILLER, "");
  if (s.endsWith("?") || NOT_A_FACT.test(s) || SECRET.test(s)) return null;
  if (s.length < MIN_CHARS || s.length > MAX_CHARS) return null;
  for (const [kind, base, pattern] of PATTERNS) {
    if (!pattern.test(s)) continue;
    const text = `${s[0]?.toUpperCase()}${s.slice(1)}`.replace(/[,;:\s]+$/, "");
    return { text: /[.!]$/.test(text) ? text : `${text}.`, kind, base };
  }
  return null;
}


const PRIVATE = new RegExp(String.raw`\b(?:allerg\w*|diagnos\w*|disease|illness|disorder|depress\w*|anxi(?:ety|ous)|therap\w+|medication|medicine|pills?|pregnan\w*|diabet\w*|cancer|asthma|adhd|autis\w*|disab\w*|surgery|insulin|lactose intolerant|deaf|blind|salary|income|wage|debt|loan|mortgage|savings|bankrupt\w*|earn|net worth|religio\w*|church|mosque|temple|christian|muslim|jewish|buddhist|hindu|atheist|god|vote|voted|politic\w*|republican|democrat|gay|lesbian|bisexual|trans(?:gender)?|divorc\w*|immigra\w*|visa|arrest\w*|${RELATION.replace("|dog|cat|pet", "")})\b`, "i");
const PET = /\b(?:dog|cat|pet)s?\b/i;
/** Whether a text is about health, money, belief or other people. When in doubt, it is. A pet isn't. */
export const isPrivate = (text: string, kind: AnyKind): boolean => PRIVATE.test(text) || (kind === "person" && !PET.test(text));

const day = (date: string | null) => date?.slice(0, 10) ?? "";

/** What the sentence patterns find in the user's own messages, newest chats first. */
export function factsByRules(chats: readonly Chat[]): ChatFact[] {
  return chats.flatMap((chat) => chat.messages.filter((m) => m.role === "user").flatMap((message) => sentences(message.text).flatMap((sentence): ChatFact[] => {
    const hit = asCandidate(sentence);
    return hit ? [{ text: hit.text, kind: hit.kind, chat: chat.id, title: chat.title, date: day(message.createdAt ?? chat.createdAt), quote: sentence, isPrivate: isPrivate(hit.text, hit.kind) }] : [];
  })));
}

/** Saved memories and custom instructions that the export holds. The user or ChatGPT wrote these down on purpose. */
export function factsWrittenDown({ savedMemories, instructions, chats }: Pick<ChatExport, "savedMemories" | "instructions" | "chats">): ChatFact[] {
  const titles = new Map(chats.map((chat) => [chat.id, chat.title]));
  const make = (text: string, kind: AnyKind, chat: string | null, date: string | null, title: string): ChatFact => ({ text, kind, chat: chat ?? "", title, date: day(date), quote: text, isPrivate: isPrivate(text, kind) });
  const lines = (texts: string[]) => texts.flatMap((text) => text.split("\n")).map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter((line) => line.length > 1);
  return [
    ...savedMemories.filter(({ text }) => text.trim().length >= 4 && text.length <= MAX_SAVED_CHARS && !SECRET.test(text)).map(({ text, chatId, date }) => make(text.trim(), classify(text), chatId, date, titles.get(chatId ?? "") ?? "saved memory")),
    ...lines(instructions.about).map((text) => make(text, classify(text), null, null, "your custom instructions")),
    ...lines(instructions.answers).map((text) => make(text, "instruction", null, null, "your custom instructions")),
  ];
}

/** A list of saved memories, as ChatGPT writes it out when asked, or as the user copied it. */
export function factsFromList(text: string): ChatFact[] {
  return text.split("\n").flatMap((raw): ChatFact[] => {
    const line = raw.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, "");
    const [, date = "", rest = line] = /^\[?(\d{4}-\d\d-\d\d)\]?\s*[-–:]?\s*(.*)$/.exec(line) ?? [];
    const words = rest.trim();
    if (words.length < 4 || words.length > MAX_SAVED_CHARS || /^`{3}|^#|:$/.test(words) || SECRET.test(words)) return [];
    const kind = classify(words);
    return [{ text: words, kind, chat: "", title: "saved memory", date, quote: words, isPrivate: isPrivate(words, kind) }];
  });
}
