// Colors a pasted JWT by part, as jwt.io does: header, payload and signature each
// in their own color, so a token cut short or pasted twice shows at a glance.
// A leading "Authorization: Bearer" and surrounding quotes are dimmed.

import type { StreamParser } from "@codemirror/language";

/** Header, payload, signature; anything after a third dot (a JWE's extra parts) is left plain. */
const PART_TOKENS = ["string", "keyword", "propertyName"] as const;

export const jwtMode: StreamParser<{ part: number }> = {
  name: "jwt",
  startState: () => ({ part: 0 }),
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    if (stream.eatSpace()) return null;
    if (state.part === 0 && stream.match(/^(authorization:\s*)?["']?bearer\b/i)) return "comment";
    if (stream.match(/^["',]/)) return "comment";
    if (stream.eat(".")) {
      state.part++;
      return "punctuation";
    }
    if (!stream.match(/^[^.\s"',]+/)) stream.next();
    return PART_TOKENS[state.part] ?? null;
  },
};
