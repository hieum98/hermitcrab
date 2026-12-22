/** Finds text that looks like a key. It never returns the key itself. */

const PREFIXES = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_[A-Za-z0-9_]{20,}/, /\bglpat-[A-Za-z0-9_-]{16,}/,
  /\bsk-[A-Za-z0-9_-]{16,}/, /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/, /\bAKIA[A-Z0-9]{12,}/, /\bASIA[A-Z0-9]{12,}/,
  /\bAIza[A-Za-z0-9_-]{30,}/, /\bhf_[A-Za-z0-9]{20,}/, /\bnpm_[A-Za-z0-9]{30,}/, /\bya29\.[A-Za-z0-9_-]{20,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const NAME = "(?:[A-Za-z0-9_-]*(?:token|secret|passw(?:or)?d|credentials?|api[_-]?key|access[_-]?key|private[_-]?key)|(?:[A-Za-z0-9]+[_-])*(?:key|pwd|auth|authorization|bearer))";
const VALUE = "[\"']?(?:(?:bearer|basic)\\s+)?([^\\s\"'&,;]{8,})";
/** `token = "abc123..."`, `?key=abc123...` */
const NAMED = new RegExp(`(?<![A-Za-z0-9])${NAME}["']?\\s*[=:]\\s*${VALUE}`, "gi");
/** `--api-key abc123...` too */
const NAMED_LOOSELY = new RegExp(`(?<![A-Za-z0-9])${NAME}["']?(?:\\s*[=:]\\s*|\\s+)${VALUE}`, "gi");
const LOGIN_IN_URL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:([^\s/@]+)@/i;
const LONG = /[A-Za-z0-9+/_=-]{24,}/g;

const isReference = (text: string) => /^(?:Bearer\s+)?\$\{?[A-Za-z_]\w*\}?$/.test(text) || /^<[^>]*>$/.test(text);

/** Letters and digits mixed with no words in between, as in a random key. Hashes, paths and ids don't count. */
function looksRandom(text: string): boolean {
  const mixed = text.split(/[^A-Za-z0-9]+/).filter((piece) => !/^(?:[A-Z]?[a-z]+|[A-Z]+|[0-9]+|[0-9a-f]+)$/.test(piece)).join("");
  if (mixed.length < 16 || !/[0-9]/.test(mixed) || !/[a-z]/.test(mixed) || !/[A-Z]/.test(mixed)) return false;
  const switches = [...mixed].filter((c, i) => i > 0 && kind(c) !== kind(mixed[i - 1] ?? "")).length;
  return switches / mixed.length > 0.3;
}
const kind = (c: string) => (/[0-9]/.test(c) ? 0 : /[a-z]/.test(c) ? 1 : 2);

/** `strict` also takes a named value made of plain letters, for settings rather than prose. */
export function holdsKey(text: string, strict = false): boolean {
  if (PREFIXES.some((p) => p.test(text))) return true;
  const login = LOGIN_IN_URL.exec(text)?.[1];
  if (login && !isReference(login)) return true;
  for (const [, value = ""] of text.matchAll(strict ? NAMED_LOOSELY : NAMED)) {
    if (!isReference(value) && (strict || (/[0-9]/.test(value) && /[A-Za-z]/.test(value)))) return true;
  }
  return (text.match(LONG) ?? []).some(looksRandom);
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

const SAID = new RegExp(`(?<![A-Za-z0-9])${NAME}["'\`]?\\s*(:|=|\\bis\\b|\\s)\\s*["'\`]?(?:(?:bearer|basic)\\s+)?([^\\s"'\`,;]{8,})(.*)`, "gi");

/** For notes in plain words, like "the password is ...". Here a wrong alarm costs little: the user can add the note by hand. */
export function noteHoldsKey(text: string): boolean {
  if (holdsKey(text)) return true;
  for (const [, link = "", value = "", rest = ""] of text.matchAll(SAID)) {
    if (isReference(value)) continue;
    const mixed = /[0-9]/.test(value) && /[A-Za-z]/.test(value);
    // "password: correcthorsebattery" with nothing after it. "Token: refreshed every night" goes on.
    if (mixed || (/[:=]/.test(link) && !/\w/.test(rest))) return true;
  }
  return false;
}

/** The number of the first line that looks like it holds a key, or null. For whole files, where ordinary words about keys are common. */
export function lineWithKey(text: string): number | null {
  const at = text.split(/\r?\n/).findIndex((line) => {
    if (holdsKey(line)) return true;
    return [...line.matchAll(SAID)].some(([, , value = ""]) => !isReference(value) && /[0-9]/.test(value) && /[A-Za-z]/.test(value));
  });
  return at < 0 ? null : at + 1;
}

const HIDDEN = "[hidden, it looks like a key]";

/** The last net before something is shown: takes out whatever still looks like a key. */
export function hideKeys(text: string): string {
  let shown = text.replace(LOGIN_IN_URL, (all, login: string) => (isReference(login) ? all : all.replace(login, HIDDEN)));
  for (const pattern of PREFIXES) shown = shown.replace(new RegExp(pattern.source, "g"), HIDDEN);
  shown = shown.replace(NAMED, (all, value: string) => (!isReference(value) && /[0-9]/.test(value) && /[A-Za-z]/.test(value) ? all.replace(value, HIDDEN) : all));
  return shown.replace(LONG, (piece) => (looksRandom(piece) ? HIDDEN : piece));
}
