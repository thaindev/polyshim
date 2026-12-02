// Contract with the Rust command `codec_run`.
// Mirrors `src-tauri/src/modules/codec/types.rs`; keep both in sync.

export type CodecDirection = "encode" | "decode";
export type HexSeparator = "none" | "space";
export type UrlMode = "component" | "form" | "full";
export type HtmlMode = "special" | "nonAscii";

export type FormatSpec =
  | { type: "base64"; urlSafe: boolean; padding: boolean }
  | { type: "hex"; uppercase: boolean; separator: HexSeparator }
  | { type: "url"; mode: UrlMode }
  | { type: "html"; mode: HtmlMode }
  | { type: "jsonString" }
  | { type: "base32"; padding: boolean }
  | { type: "binary" };

export type FormatId = FormatSpec["type"];

export interface CodecRequest {
  direction: CodecDirection;
  format: FormatSpec;
  input: string;
}

export interface CodecResponse {
  /** The text; for decoded bytes that aren't text, their hex dump. */
  output: string;
  /** Set when the decoded bytes aren't text (an image, a PDF, compressed data …). */
  binary?: BinaryInfo;
}

export interface BinaryInfo {
  size: number;
  mime?: string;
  /** e.g. "PNG image". */
  kind?: string;
  /** Standard Base64 of the bytes, for an image preview. */
  base64?: string;
  /** The hex dump covers only the start. */
  truncated: boolean;
}
