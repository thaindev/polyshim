// Contract with the Rust command `encryption_run`.
// Mirrors `src-tauri/src/modules/encryption/types.rs`; keep both in sync.

export type Encoding = "utf8" | "hex" | "base64" | "base64url";
export type Direction = "encrypt" | "decrypt";
export type AesMode = "gcm" | "cbc" | "ctr" | "ecb";
export type AesKeySize = 128 | 192 | 256;
export type HashAlg = "sha256" | "sha512";

export interface Encoded {
  value: string;
  encoding: Encoding;
}

export type CipherSpec =
  | { type: "aes"; keySize: AesKeySize; mode: AesMode }
  | { type: "chacha20-poly1305" }
  | { type: "xchacha20-poly1305" };

export type KdfSpec =
  | { type: "pbkdf2"; hash: HashAlg; iterations: number }
  | { type: "scrypt"; logN: number; r: number; p: number }
  | { type: "argon2id"; memoryKib: number; iterations: number; parallelism: number }
  | { type: "openssl" };

export type KeySpec =
  | { type: "raw"; key: Encoded }
  | { type: "passphrase"; passphrase: string; kdf: KdfSpec; salt: Encoded | null };

export type IvSpec = { type: "prepended" } | { type: "explicit"; iv: Encoded };

export interface CryptoRequest {
  direction: Direction;
  cipher: CipherSpec;
  key: KeySpec;
  iv: IvSpec;
  aad: Encoded | null;
  input: Encoded;
  outputEncoding: Encoding;
}

export interface CryptoResponse {
  output: string;
  ivHex: string | null;
  saltHex: string | null;
}
