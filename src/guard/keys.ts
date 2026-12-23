/** Finds text that looks like a key. It never returns the key itself. */

const PREFIXES = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_[A-Za-z0-9_]{20,}/, /\bglpat-[A-Za-z0-9_-]{16,}/,
  /\bsk-(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{16,}/, /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/, /\bAKIA[A-Z0-9]{12,}/, /\bASIA[A-Z0-9]{12,}/,
  /\bAIza[A-Za-z0-9_-]{30,}/, /\bhf_[A-Za-z0-9]{20,}/, /\bnpm_[A-Za-z0-9]{30,}/, /\bya29\.[A-Za-z0-9_-]{20,}/,
  /\bwhsec_[A-Za-z0-9+/=]{20,}/, /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/, /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/, /\bdop_v1_[a-f0-9]{40,}/, /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{24,}/,
  /\bxapp-[A-Za-z0-9-]{16,}/, /\bAGE-SECRET-KEY-[A-Z0-9]{20,}/, /\bhttps:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]{20,}/, /\bhttps:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/,
];
/** Names whose value is always meant to stay secret. */
const PASS = "[A-Za-z0-9_-]*(?:passw(?:or)?d|passphrase)|(?:[A-Za-z0-9]+[_-])*(?:pwd|pass|pw)|(?:[A-Za-z0-9]+[_-])+pat";
const NAME = `(?:[A-Za-z0-9_-]*(?:token|secret|credentials?|api[ _-]?key|access[ _-]?key|private[ _-]?key|secret[ _-]?key[ _-]?base)|${PASS}|(?:[A-Za-z0-9]+[_-])*(?:key|auth|authorization|bearer))`;
const VALUE = "[\"']?(?:(?:bearer|basic)\\s+)?([^\\s\"'&,;]{8,})";
/** `--api-key abc123...`, `token = abc123...`. For settings. */
const NAMED_LOOSELY = new RegExp(`(?<![A-Za-z0-9])${NAME}["']?(?:\\s*[=:]\\s*|\\s+)${VALUE}`, "gi");
/** For text: `token = "abc123..."`, `password for staging: abc123...`, `the password is abc123...`, `?key=abc123...` */
const NAMED = new RegExp(`(?<![A-Za-z0-9])(?<name>${NAME})["']?(?:\\s+(?:for|of|to|on|in|at)(?:\\s+[\\w.-]+){1,3}?)?\\s*(?<link>=>|:=|[:=>]|\\bis\\b(?:\\s*:)?|\\s)\\s*["']?(?:(?:bearer|basic)\\s+)?(?<value>[^\\s"'&,;]{8,})(?<rest>.*)`, "gi");
const IS_PASS = new RegExp(`^(?:${PASS})$`, "i");
const LOGIN_IN_URL = /\b[a-z][a-z0-9+.-]*:\/\/([^\s/:@]*):([^\s/@]+)@([^\s/:?#]*)/i;
const LONG = /[A-Za-z0-9+/_=-]{24,}/g;
/** Passwords on a command line. */
const COMMANDS = [
  /\b(?:curl|wget|http|https)\b.*\s(?:-u|--user)[ =]?["']?[^\s:"']+:([^\s"']{6,})/, /\bsshpass\s+-p\s*["']?([^\s"']{6,})/, /\bdocker\s+login\b.*\s-p[ =]?["']?([^\s"']{6,})/, /\b(?:mysql|mysqldump|mysqladmin|mariadb)\b.*\s-p([^\s"']{6,})/,
  /\s--(?:password|passwd|pass|token|secret|api-key|access-key)[ =]["']?([^\s"'-][^\s"']{7,})/,
];

const isReference = (text: string) => /^(?:Bearer\s+)?\$\{?[A-Za-z_]\w*\}?$/.test(text) || /^<[^>]*>$/.test(text) || /^\$[({]|^\{\{/.test(text);
/** Words that stand where a value will go, or code that fetches it. */
const isStandIn = (text: string) => isReference(text) || /^(?:your|my|some)[-_]|^(?:change[-_]?me|example|placeholder|insert|replace|dummy|fake|x{3,}|\*{3,}|\.{3})|^(?:process\.env|os\.environ|env\.|import\.meta|getenv)|[([]\S*$/i.test(text);
/** Several ordinary pieces, like "v1-deps-linux", "oauth2-proxy" or "response2.data". */
function isWordy(text: string): boolean {
  const pieces = text.replace(/[.!?)\]}]+$/, "").split(/[-_./+@:,()[\]{}\\]+/).filter(Boolean);
  return pieces.length > 1 && pieces.every((piece) => /^(?:[A-Za-z]+\d{0,5}|v?\d+|\d+[A-Za-z]{1,3})$/.test(piece));
}

const kind = (c: string) => (/[0-9]/.test(c) ? 0 : /[a-z]/.test(c) ? 1 : 2);
/** How long the pieces are that a person could read: words, abbreviations, numbers. */
const pieceLength = (text: string) => text.length / (text.match(/[A-Z]?[a-z]+|[A-Z]+|[0-9]+/g)?.length || 1);
/** Letters and digits mixed with no words in between, as in a random key. Hashes, paths and ids don't count. */
function looksRandom(text: string): boolean {
  if (/[-_/]/.test(text)) {
    // Names of folders and files mix too, but hold few numbers and longer pieces.
    return text.split("/").some((part) => part.length >= 20 && (part.match(/[0-9]+/g)?.length ?? 0) >= 4 && /[a-z]/.test(part) && /[A-Z]/.test(part) && pieceLength(part.replace(/[-_]/g, "")) < 2.5 && isMixed(part));
  }
  return isMixed(text) && pieceLength(text) < 2.8;
}
function isMixed(text: string): boolean {
  const mixed = text.split(/[^A-Za-z0-9]+/).filter((piece) => !/^(?:[A-Z]?[a-z]+|[A-Z]+|[0-9]+|[0-9a-f]+)$/.test(piece)).join("");
  if (mixed.length < 16 || !/[0-9]/.test(mixed) || !/[a-z]/.test(mixed) || !/[A-Z]/.test(mixed)) return false;
  return [...mixed].filter((c, i) => i > 0 && kind(c) !== kind(mixed[i - 1] ?? "")).length / mixed.length > 0.3;
}

/** Values that have the shape of a well-known kind of key. */
const shapesIn = (text: string): string[] => PREFIXES.flatMap((p) => text.match(new RegExp(p.source, "g")) ?? []).filter((value) => !/x{12,}$/i.test(value));
export const holdsKnownKey = (text: string): boolean => shapesIn(text).length > 0;

/**
 * Every value on one line that looks like a key. A file held back is a loss for the user, and a key let through is a leak,
 * so names, shapes and commands count, and paths, versions and stand-ins don't. `note`: a line of memory, held to a stricter rule.
 */
function keysIn(raw: string, note = false): string[] {
  // Very long lines, as in packed scripts, are taken in pieces that overlap.
  if (raw.length > 4000) return Array.from({ length: Math.ceil(raw.length / 3500) }, (_, i) => keysIn(raw.slice(i * 3500, i * 3500 + 4000), note)).flat();
  const found = shapesIn(raw);
  const line = raw.replace(/[*`]+/g, "").replace(/\s*\|\s*/g, (bar) => (/^\s*\|/.test(raw) ? " : " : bar));
  const login = LOGIN_IN_URL.exec(line);
  if (login) {
    const [, user = "", pass = "", host = ""] = login;
    const isSample = isStandIn(pass) || pass === user || /^(?:pass(?:word)?|secret)$/i.test(pass) || (/^(?:localhost|127\.0\.0\.1|\[?::1\]?)$/.test(host) && pass.length < 12 && !/[0-9]/.test(pass));
    if (!isSample) found.push(pass);
  }
  for (const { groups } of line.matchAll(NAMED)) {
    const { name = "", link = "", value = "", rest = "" } = groups ?? {};
    const isPass = IS_PASS.test(name);
    const mixed = /[0-9]/.test(value) && /[A-Za-z]/.test(value);
    const alone = !/\w/.test(rest);
    if (isStandIn(value) || /x{12,}$/i.test(value) || (isWordy(value) && !(isPass && mixed && /^[:=]/.test(link))) || /^(?:~|\.{1,2})?\/|^\d{4}-\d\d-\d\d/.test(value)) continue;
    // Next to a bare name, only a note is suspect. "The key python3" is ordinary in a file.
    if (/^\s*$/.test(link) && !(note && mixed)) continue;
    if (mixed || (/[:=]/.test(link) && alone && (note || (isPass && value.length >= 14) || (/^\s*(?:export\s+|set\s+)?[A-Z][A-Z0-9_]*\s*=/.test(line) && value.length >= 12 && !/^\d+$/.test(value))))) found.push(value);
  }
  for (const command of COMMANDS) {
    const value = command.exec(line)?.[1];
    if (value && !isStandIn(value) && (value.length >= 14 || (/[0-9]/.test(value) && /[A-Za-z]/.test(value)))) found.push(value);
  }
  // An address holds long ids that open nothing by themselves. A key in one has a name, so it was found above.
  for (const piece of line.replace(/\bhttps?:\/\/\S+|\bsha(?:256|384|512)-[A-Za-z0-9+/]+=*/g, " ").match(LONG) ?? []) if (looksRandom(piece)) found.push(piece);
  return found;
}

/** `password:` with its value on the next line. `note`: also "my wifi password:". */
function isValueBelow(lines: string[], n: number, note = false): boolean {
  const above = (lines[n] ?? "").trim();
  const name = above.length > 80 ? "" : (/^\W*([A-Za-z][\w -]*?)\W*[:=]\W*$/.exec(above)?.[1] ?? "");
  const value = (lines[n + 1] ?? "").trim().replace(/^[`"'*]+|[`"'*]+$/g, "");
  return IS_PASS.test(note ? (name.split(/\s+/).at(-1) ?? "") : name) && /^\S{8,}$/.test(value) && /[0-9]/.test(value) && /[A-Za-z]/.test(value) && !isStandIn(value);
}

/** The user can say that a line is no key. That doesn't count for the shapes above. */
export const NOT_A_KEY = "hermitcrab:not-a-key";

/** The numbers of all lines that look like they hold a key, by the stricter rule for memory. */
export const noteLinesWithKey = (text: string): number[] => {
  const lines = text.split(/\r?\n/);
  return lines.flatMap((line, n) => (keysIn(line, true).length > 0 ? [n + 1] : isValueBelow(lines, n, true) ? [n + 1, n + 2] : []));
};
/** A private key as a whole, also when its end is missing. */
export const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*-----|$)/g;

function firstLine(text: string, note: boolean): number | null {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((line, n) => (line.includes(NOT_A_KEY) ? holdsKnownKey(line) : keysIn(line, note).length > 0 || isValueBelow(lines, n)));
  return at < 0 ? null : at + 1;
}

/** The number of the first line of a file that looks like it holds a key, or null. */
export const lineWithKey = (text: string): number | null => firstLine(text, false);
/** For memory. Here a wrong alarm costs one line, so plain words like "the password is ..." count sooner. */
export const noteHoldsKey = (text: string): boolean => firstLine(text, true) !== null;

/** A file's text for looking through it, also when it's in UTF-16. */
export const textToScan = (bytes: Uint8Array): string => new TextDecoder("latin1").decode(bytes.includes(0) ? bytes.filter((byte) => byte !== 0) : bytes);

/** The last net before something is shown: takes out whatever looks like a key. */
export const hideKeys = (text: string): string =>
  text.split("\n").map((line) => [...new Set(keysIn(line))].sort((a, b) => b.length - a.length).reduce((shown, value) => shown.replaceAll(value, "[hidden, it looks like a key]"), line)).join("\n");

/** `strict` also takes a named value made of plain letters, for settings rather than text. */
export function holdsKey(text: string, strict = false): boolean {
  if (!strict) return text.split("\n").some((line) => keysIn(line).length > 0);
  if (holdsKnownKey(text)) return true;
  const login = LOGIN_IN_URL.exec(text)?.[2];
  if (login && !isReference(login)) return true;
  for (const [, value = ""] of text.matchAll(NAMED_LOOSELY)) if (!isReference(value)) return true;
  return (text.match(LONG) ?? []).some(isMixed);
}

const SECRET_NAME = /(?:^|[^a-z])(?:[a-z0-9]*(?:token|secret|passw(?:or)?d|passphrase|apikey|accesskey|credentials?)|key|pass|pwd|pat|pin|sig|signature|code|auth|authorization|cookie|session|bearer)$/i;
const splitCamel = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2");
const isSecretName = (name: string) => SECRET_NAME.test(name) || SECRET_NAME.test(splitCamel(name));
/** A piece of 20 or more letters and digits, or a long number in hex, says nothing to a person, so it's taken for a key. */
const isOpaque = (piece: string) =>
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(piece) || /^[0-9a-f]{20,}$/i.test(piece) || (piece.length >= 20 && /^[A-Za-z0-9+=]+$/.test(piece) && /[0-9]/.test(piece) && /[A-Za-z]/.test(piece));

/**
 * Whether a server's command line or address may hold a key. Stricter than for prose:
 * a server left out can be added by hand, and a key in a repo can't be taken back.
 */
export function commandHoldsKey(words: string[]): boolean {
  return words.some((word, i) => {
    if (holdsKey(word, true)) return true;
    const flag = /^--?([A-Za-z][\w-]*)$/.exec(words[i - 1] ?? "")?.[1];
    if (flag && !word.startsWith("-") && !isReference(word)) {
      if (isSecretName(flag)) return true;
      if (/^(?:u|user|userpwd)$/.test(flag) && /^[^:\s]+:./.test(word)) return true;
      if (/^(?:header|H)$/.test(flag) && /^[\w-]+:\s*\S/.test(word) && !isReference(word.replace(/^[\w-]+:\s*/, ""))) return true;
    }
    // A lone name before the @ of an address is often a key.
    const login = /^[a-z][a-z0-9+.-]*:\/\/([^\s/@]+)@/i.exec(word)?.[1];
    if (login && !isReference(login) && login !== "git") return true;
    if (/^--?header[= ][\w-]+:\s*\S/i.test(word) && !/\$\{\w+\}\s*$/.test(word)) return true;
    // name=value anywhere: a flag, a shell line or an address.
    for (const [, name = "", value = ""] of word.matchAll(/([A-Za-z][\w-]*)(?:=|:(?!\/))([^\s&;,"']+)/g)) if (isSecretName(name) && !isReference(value)) return true;
    return word.split(/[\s/?&=#:@"']+/).some(isOpaque);
  });
}
