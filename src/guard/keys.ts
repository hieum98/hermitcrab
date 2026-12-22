/** Finds text that looks like a key. It never returns the key itself. */

const PREFIXES = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_[A-Za-z0-9_]{20,}/, /\bglpat-[A-Za-z0-9_-]{16,}/,
  /\bsk-[A-Za-z0-9_-]{16,}/, /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/, /\bAKIA[A-Z0-9]{12,}/, /\bASIA[A-Z0-9]{12,}/,
  /\bAIza[A-Za-z0-9_-]{30,}/, /\bhf_[A-Za-z0-9]{20,}/, /\bnpm_[A-Za-z0-9]{30,}/, /\bya29\.[A-Za-z0-9_-]{20,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const NAME = "(?:[A-Za-z0-9_-]*(?:token|secret|passw(?:or)?d|credentials?|api[_-]?key|access[_-]?key|private[_-]?key)|(?:[A-Za-z0-9]+[_-])*(?:key|pwd|auth|authorization|bearer))";
const VALUE = "[\"']?(?:bearer\\s+)?([^\\s\"'&,;]{8,})";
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

/** `strict` also takes a named value made of plain letters, for places that hold settings and not prose. */
export function holdsKey(text: string, strict = false): boolean {
  if (PREFIXES.some((p) => p.test(text))) return true;
  const login = LOGIN_IN_URL.exec(text)?.[1];
  if (login && !isReference(login)) return true;
  for (const [, value = ""] of text.matchAll(strict ? NAMED_LOOSELY : NAMED)) {
    if (!isReference(value) && (strict || (/[0-9]/.test(value) && /[A-Za-z]/.test(value)))) return true;
  }
  return (text.match(LONG) ?? []).some(looksRandom);
}
