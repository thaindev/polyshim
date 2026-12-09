// Characters that look like a line break, a space or nothing, which JSON doesn't take between
// its values (only space, tab, \n and \r): copied from a web page, a chat or a document, they make
// text that looks right fail to parse.

export interface Invisible {
  /** "U+2028". */
  code: string;
  /** "line separator". */
  name: string;
  /** What it stands for in JSON: a line break, a space, or nothing. */
  replacement: "\n" | " " | "";
}

const NAMES: Record<number, [string, Invisible["replacement"]]> = {
  0x85: ["next line", "\n"],
  0x2028: ["line separator", "\n"],
  0x2029: ["paragraph separator", "\n"],
  0xa0: ["non-breaking space", " "],
  0x200b: ["zero-width space", ""],
  0x200c: ["zero-width non-joiner", ""],
  0x200d: ["zero-width joiner", ""],
  0x2060: ["word joiner", ""],
  0xfeff: ["byte order mark", ""],
};

/** The Unicode spaces besides U+00A0 (en, em, thin, ideographic …). */
const OTHER_SPACE = /[\u1680\u2000-\u200a\u202f\u205f\u3000]/;

export const INVISIBLE = /[\u0085\u00a0\u1680\u2000-\u200d\u2028\u2029\u202f\u205f\u2060\u3000\ufeff]/;

/** The character, when it is one of these; null otherwise. */
export function invisible(c: string | undefined): Invisible | null {
  if (!c || !INVISIBLE.test(c)) return null;
  const n = c.codePointAt(0)!;
  const [name, replacement] = NAMES[n] ?? (OTHER_SPACE.test(c) ? ["space", " "] : ["invisible character", ""]);
  return { code: `U+${n.toString(16).toUpperCase().padStart(4, "0")}`, name, replacement };
}
