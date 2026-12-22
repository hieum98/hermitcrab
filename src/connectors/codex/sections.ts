import { sha256 } from "../files.ts";

/** The comment marks around Hermitcrab's part of a file it shares with the user. */
export interface Marks {
  start: string;
  /** The end mark also carries a hash of the part, so an edit by the user shows. */
  end: (hash: string) => string;
  endPattern: RegExp;
}

export const markdownMarks = (name: string): Marks => ({
  start: `<!-- hermitcrab:${name}:start -->`,
  end: (hash) => `<!-- hermitcrab:${name}:end ${hash} -->`,
  endPattern: new RegExp(`^<!-- hermitcrab:${name}:end ([0-9a-f]*) -->$`, "m"),
});

export const tomlMarks: Marks = {
  start: "# hermitcrab:start",
  end: (hash) => `# hermitcrab:end ${hash}`,
  endPattern: /^# hermitcrab:end ([0-9a-f]*)$/m,
};

export interface Split {
  /** The file without Hermitcrab's part. */
  own: string;
  /** Hermitcrab's part, or null when there's none. */
  part: string | null;
  /** True when someone changed the part since Hermitcrab wrote it. */
  edited: boolean;
  /** Where the part stood in `own`. */
  at: number;
}

const checksum = (part: string) => sha256(part).slice(0, 12);

export function split(text: string, marks: Marks): Split {
  const from = text.startsWith(`${marks.start}\n`) ? 0 : text.indexOf(`\n${marks.start}\n`) + 1;
  const none = { own: text, part: null, edited: false, at: text.length };
  if (from === 0 && !text.startsWith(`${marks.start}\n`)) return none;
  const rest = text.slice(from + marks.start.length + 1);
  const end = marks.endPattern.exec(rest);
  if (!end) return { ...none, edited: true }; // a start without an end: leave it all alone
  const part = rest.slice(0, end.index).replace(/\n$/, "");
  // Hermitcrab puts one empty line in front of its part.
  const before = text.slice(0, from).replace(/\n\n$/, "\n");
  const after = rest.slice(end.index + end[0].length).replace(/^\n/, "");
  return { own: before + after, part, edited: checksum(part) !== end[1], at: before.length };
}

/** Puts a part into a file, where the old one stood or at the end. An empty part leaves only the user's text. */
export function join(split: Split, part: string, marks: Marks): string {
  if (!part) return split.own;
  let before = split.own.slice(0, split.at);
  if (before && !before.endsWith("\n")) before += "\n";
  if (before) before += "\n";
  return `${before}${marks.start}\n${part}\n${marks.end(checksum(part))}\n${split.own.slice(split.at)}`;
}

/** Text from the user can't contain a line that reads as one of the marks. */
export const withoutMarks = (text: string): string => text.replace(/^(?:<!--|#) hermitcrab:.*$\n?/gm, "");
