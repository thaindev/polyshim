// UI form state and its pure transformations.

import { type Detected, detectFormat } from "./detect";
import type { CodecDirection, CodecRequest, FormatId, FormatSpec, HexSeparator, HtmlMode, UrlMode } from "./types";

/** "auto": decoding works out the format from the input (encoding has none to find: Base64). */
export type FormatChoice = FormatId | "auto";

export interface CodecForm {
  direction: CodecDirection;
  format: FormatChoice;
  // Options are kept per format so switching formats does not lose choices.
  base64UrlSafe: boolean;
  base64Padding: boolean;
  hexUppercase: boolean;
  hexSeparator: HexSeparator;
  urlMode: UrlMode;
  htmlMode: HtmlMode;
  base32Padding: boolean;
  input: string;
}

/** Most common choices: decode whatever is pasted; JS-compatible URL component encoding. */
export const DEFAULT_FORM: CodecForm = {
  direction: "decode",
  format: "auto",
  base64UrlSafe: false,
  base64Padding: true,
  hexUppercase: false,
  hexSeparator: "none",
  urlMode: "component",
  htmlMode: "special",
  base32Padding: true,
  input: "",
};

/** What "auto" found in the input (decoding only); null when nothing fits. */
export function detected(f: CodecForm): Detected | null {
  return f.format === "auto" && f.direction === "decode" ? detectFormat(f.input) : null;
}

/** The format used: the one picked, or the one found; null when "auto" finds none (or a JWT). */
export function effectiveFormat(f: CodecForm): FormatId | null {
  if (f.format !== "auto") return f.format;
  if (f.direction === "encode") return "base64";
  const found = detectFormat(f.input);
  return found === "jwt" ? null : found;
}

export function buildFormatSpec(f: CodecForm, format: FormatId): FormatSpec {
  switch (format) {
    case "base64":
      return { type: "base64", urlSafe: f.base64UrlSafe, padding: f.base64Padding };
    case "hex":
      return { type: "hex", uppercase: f.hexUppercase, separator: f.hexSeparator };
    case "url":
      return { type: "url", mode: f.urlMode };
    case "html":
      return { type: "html", mode: f.htmlMode };
    case "base32":
      return { type: "base32", padding: f.base32Padding };
    case "jsonString":
    case "binary":
      return { type: format };
  }
}

/** Null when there is nothing to convert. */
export function buildRequest(f: CodecForm): CodecRequest | null {
  const format = effectiveFormat(f);
  if (f.input.length === 0 || !format) return null;
  return { direction: f.direction, format: buildFormatSpec(f, format), input: f.input };
}

/** The swap button: flips direction, feeding the output back in as input; without one the input is kept. */
export function switchDirection(f: CodecForm, output: string | null): CodecForm {
  // The format found stays: re-encoding what was decoded uses the same one.
  const format = effectiveFormat(f) ?? f.format;
  return { ...f, format, direction: f.direction === "encode" ? "decode" : "encode", input: output ?? f.input };
}

/**
 * Whether the format has options that affect the current direction.
 * Decoders are lenient, so only URL's form mode ("+" as space) matters there.
 */
export function hasOptions(f: CodecForm): boolean {
  const format = effectiveFormat(f);
  if (f.direction === "decode") return format === "url";
  return !!format && !["jsonString", "binary"].includes(format);
}
