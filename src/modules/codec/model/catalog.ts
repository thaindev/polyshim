import type { Option } from "../../../shared/ui";
import type { FormatId, HexSeparator, HtmlMode, UrlMode } from "./types";

export interface FormatInfo {
  id: FormatId;
  label: string;
  /** On the format bar. */
  short: string;
  /** How decoding treats input, shown when decoding. */
  decodeHint: string;
}

/** Sidebar-independent list, most common first. */
export const FORMATS: readonly FormatInfo[] = [
  { id: "base64", short: "Base64", label: "Base64", decodeHint: "Accepts standard and URL-safe alphabets, with or without padding" },
  { id: "url", short: "URL", label: "URL", decodeHint: "Decodes %XX sequences" },
  { id: "hex", short: "Hex", label: "Hex", decodeHint: 'Accepts "0x" prefix and space, colon, dash or comma separators' },
  { id: "html", short: "HTML", label: "HTML entities", decodeHint: "Decodes named (&amp;) and numeric (&#233; &#xE9;) entities" },
  { id: "jsonString", short: "JSON", label: "JSON string", decodeHint: "Unescapes \\n \\t \\\" \\uXXXX; surrounding quotes are optional" },
  { id: "base32", short: "Base32", label: "Base32", decodeHint: "RFC 4648; case-insensitive, padding optional" },
  { id: "binary", short: "Binary", label: "Binary", decodeHint: "Groups of 8 bits; whitespace ignored" },
];

export function formatInfo(id: FormatId): FormatInfo {
  return FORMATS.find((f) => f.id === id)!;
}

export const BASE64_VARIANTS: readonly Option<"standard" | "urlSafe">[] = [
  { value: "standard", label: "Standard" },
  { value: "urlSafe", label: "URL-safe" },
];

export const HEX_CASES: readonly Option<"lower" | "upper">[] = [
  { value: "lower", label: "lowercase" },
  { value: "upper", label: "UPPERCASE" },
];

export const HEX_SEPARATORS: readonly Option<HexSeparator>[] = [
  { value: "none", label: "No separator" },
  { value: "space", label: "Space" },
];

/** Named by what is encoded; JavaScript's names are in `URL_MODE_HINTS`. */
export const URL_MODES: readonly Option<UrlMode>[] = [
  { value: "component", label: "One value (encodes : / ? & = too)" },
  { value: "form", label: "Form value (space as +)" },
  { value: "full", label: "Whole URL (keeps : / ? & =)" },
];

/** Shown beside the mode: what it is for, and its name in JavaScript or the spec. */
export const URL_MODE_HINTS: Record<UrlMode, string> = {
  component: "A value inside a URL, e.g. after redirect_uri= · encodeURIComponent",
  form: "What HTML forms send; + is a space · x-www-form-urlencoded",
  full: "A whole URL made valid (spaces, accents) · encodeURI",
};

export const HTML_MODES: readonly Option<HtmlMode>[] = [
  { value: "special", label: "Special characters only" },
  { value: "nonAscii", label: "Special + non-ASCII" },
];
