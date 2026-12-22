/** Finds text that looks like a key. It never returns the key itself. */

const PREFIXES = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bgithub_pat_[A-Za-z0-9_]{20,}/, /\bglpat-[A-Za-z0-9_-]{16,}/,
  /\bsk-[A-Za-z0-9_-]{16,}/, /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/, /\bAKIA[A-Z0-9]{12,}/, /\bASIA[A-Z0-9]{12,}/,
  /\bAIza[A-Za-z0-9_-]{30,}/, /\bhf_[A-Za-z0-9]{20,}/, /\bnpm_[A-Za-z0-9]{30,}/, /\bya29\.[A-Za-z0-9_-]{20,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const NAME = "(?:api[_-]?key|access[_-]?key|private[_-]?key|token|secret|passw(?:or)?d|passwd|pwd|credentials?|auth(?:orization)?|bearer|key)";
/** `token = "abc123..."`, `--api-key abc123...`, `?key=abc123...` */
const NAMED = new RegExp(`(?:^|[^A-Za-z])[A-Za-z0-9_-]*${NAME}["']?\\s*(?:[=:]\\s*|\\s)["']?(?:bearer\\s+)?([^\\s"'&,;]{8,})`, "gi");
const LOGIN_IN_URL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:([^\s/@]+)@/i;
const LONG = /[A-Za-z0-9+/_=-]{24,}/g;

const isReference = (text: string) => /^(?:Bearer\s+)?\$\{?[A-Za-z_]\w*\}?$/.test(text) || /^<[^>]*>$/.test(text);

/** Letters and digits mixed with no words in between, as in a random key. Hashes, paths and ids with words don't count. */
function looksRandom(text: string): boolean {
  if (/^[0-9a-f-]+$/i.test(text) || /^[0-9]+$/.test(text)) return false;
  if (!/[0-9]/.test(text) || !/[a-z]/.test(text) || !/[A-Z]/.test(text)) return false;
  const switches = [...text].filter((c, i) => i > 0 && kind(c) !== kind(text[i - 1] ?? "")).length;
  return switches / text.length > 0.3;
}
const kind = (c: string) => (/[0-9]/.test(c) ? 0 : /[a-z]/.test(c) ? 1 : /[A-Z]/.test(c) ? 2 : 3);

/** `strict` also takes a named value made of plain letters, for places that hold settings and not prose. */
export function holdsKey(text: string, strict = false): boolean {
  if (PREFIXES.some((p) => p.test(text))) return true;
  const login = LOGIN_IN_URL.exec(text)?.[1];
  if (login && !isReference(login)) return true;
  for (const [, value = ""] of text.matchAll(NAMED)) {
    if (!isReference(value) && (strict || (/[0-9]/.test(value) && /[A-Za-z]/.test(value)))) return true;
  }
  return (text.match(LONG) ?? []).some(looksRandom);
}
