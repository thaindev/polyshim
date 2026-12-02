// Contract with the Rust command `jwt_run`.
// Mirrors `src-tauri/src/modules/jwt/types.rs`; keep both in sync.

export type SecretEncoding = "utf8" | "base64" | "base64url" | "hex";

export interface JwtRequest {
  token: string;
  /** Null to only decode. */
  key: { value: string; secretEncoding: SecretEncoding } | null;
}

/** Builds a new token from edited JSON (`jwt_sign`). */
export interface SignRequest {
  /** JSON object text with an `alg`. */
  header: string;
  payload: string;
  /** HMAC secret or PEM private key; null for `alg: none`. */
  key: { value: string; secretEncoding: SecretEncoding } | null;
}

export interface SignResponse {
  token: string;
}

export type SignatureStatus = "notChecked" | "valid" | "invalid" | "unsigned" | "error";

export interface JwtResponse {
  /** Pretty-printed JSON, key order and number text kept. */
  header: string;
  /** Pretty-printed JSON, or the decoded text when it is not JSON. */
  payload: string;
  payloadIsJson: boolean;
  alg: string | null;
  signature: { status: SignatureStatus; message: string | null };
}
