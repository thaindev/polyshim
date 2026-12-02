// UI form state and its pure transformations (no React, fully unit-tested).

import { type AlgorithmId, type KdfType, aesKeySize, cipherInfo, isAes } from "./catalog";
import type { FormatId } from "./formats";
import type { AesMode, CipherSpec, CryptoRequest, CryptoResponse, Direction, Encoding, HashAlg, KdfSpec } from "./types";

export type KeySource = "raw" | "passphrase";

export interface EncryptionForm {
  direction: Direction;
  /** Known format fixes most settings below; "custom" exposes them all. */
  format: FormatId;
  algorithm: AlgorithmId;
  aesMode: AesMode;

  keySource: KeySource;
  key: string;
  keyEncoding: Encoding;
  passphrase: string;
  kdf: KdfType;
  pbkdf2Hash: HashAlg;
  pbkdf2Iterations: number;
  scryptLogN: number;
  scryptR: number;
  scryptP: number;
  argonMemoryKib: number;
  argonIterations: number;
  argonParallelism: number;
  salt: string;
  saltEncoding: Encoding;

  /** IV/nonce is the first bytes of the ciphertext. */
  ivPrepended: boolean;
  iv: string;
  ivEncoding: Encoding;

  aad: string;
  aadEncoding: Encoding;

  input: string;
  inputEncoding: Encoding;
  outputEncoding: Encoding;
}

/**
 * Defaults match the most common case: CryptoJS `AES.encrypt(text, passphrase)`
 * (AES-256-CBC, OpenSSL "Salted__" format, base64). Fields that only apply to
 * other choices use their own common defaults: raw keys in hex, IV prepended,
 * and KDF costs from the OWASP password storage recommendations.
 * The format-controlled fields must equal FORMATS.cryptojs.settings (tested).
 */
export const DEFAULT_FORM: EncryptionForm = {
  direction: "decrypt",
  format: "cryptojs",
  algorithm: "aes-256",
  aesMode: "cbc",
  keySource: "passphrase",
  key: "",
  keyEncoding: "hex",
  passphrase: "",
  kdf: "openssl",
  pbkdf2Hash: "sha256",
  pbkdf2Iterations: 600_000,
  scryptLogN: 17,
  scryptR: 8,
  scryptP: 1,
  argonMemoryKib: 19_456,
  argonIterations: 2,
  argonParallelism: 1,
  salt: "",
  saltEncoding: "hex",
  ivPrepended: true,
  iv: "",
  ivEncoding: "hex",
  aad: "",
  aadEncoding: "utf8",
  input: "",
  inputEncoding: "base64",
  outputEncoding: "utf8",
};

/** True when the form has enough input to attempt the operation. */
export function canRun(f: EncryptionForm): boolean {
  if (f.input.length === 0) return false;
  return f.keySource === "raw" ? f.key.trim().length > 0 : f.passphrase.length > 0;
}

/**
 * Why the KDF settings can't be sent, or null. An empty or fractional number
 * field would otherwise reach the backend and fail with a raw deserialization error.
 */
export function kdfParamsError(f: EncryptionForm): string | null {
  if (f.keySource !== "passphrase") return null;
  const fields: [string, number, number][] =
    f.kdf === "pbkdf2"
      ? [["Iterations", f.pbkdf2Iterations, 2 ** 32 - 1]]
      : f.kdf === "scrypt"
        ? [["log₂N", f.scryptLogN, 255], ["r", f.scryptR, 2 ** 32 - 1], ["p", f.scryptP, 2 ** 32 - 1]]
        : f.kdf === "argon2id"
          ? [["Memory KiB", f.argonMemoryKib, 2 ** 32 - 1], ["Iterations", f.argonIterations, 2 ** 32 - 1], ["Parallelism", f.argonParallelism, 2 ** 32 - 1]]
          : [];
  const bad = fields.find(([, v, max]) => !Number.isInteger(v) || v < 0 || v > max);
  return bad ? `${bad[0]} must be a whole number from 0 to ${bad[2].toLocaleString("en")}.` : null;
}

/** True when the KDF gets the IV from the passphrase, so the IV field does not apply. */
export function ivIsDerived(f: EncryptionForm): boolean {
  return f.keySource === "passphrase" && f.kdf === "openssl";
}

export function buildRequest(f: EncryptionForm): CryptoRequest {
  const info = cipherInfo(f.algorithm, f.aesMode);
  return {
    direction: f.direction,
    cipher: buildCipher(f.algorithm, f.aesMode),
    key:
      f.keySource === "raw"
        ? { type: "raw", key: { value: f.key, encoding: f.keyEncoding } }
        : {
            type: "passphrase",
            passphrase: f.passphrase,
            kdf: buildKdf(f),
            salt: f.kdf !== "openssl" && f.salt.trim() ? { value: f.salt, encoding: f.saltEncoding } : null,
          },
    iv: f.ivPrepended ? { type: "prepended" } : { type: "explicit", iv: { value: f.iv, encoding: f.ivEncoding } },
    aad: info.aead && f.aad ? { value: f.aad, encoding: f.aadEncoding } : null,
    input: { value: f.input, encoding: f.inputEncoding },
    outputEncoding: f.outputEncoding,
  };
}

function buildCipher(algorithm: AlgorithmId, mode: AesMode): CipherSpec {
  return isAes(algorithm) ? { type: "aes", keySize: aesKeySize(algorithm), mode } : { type: algorithm };
}

function buildKdf(f: EncryptionForm): KdfSpec {
  switch (f.kdf) {
    case "pbkdf2":
      return { type: "pbkdf2", hash: f.pbkdf2Hash, iterations: f.pbkdf2Iterations };
    case "scrypt":
      return { type: "scrypt", logN: f.scryptLogN, r: f.scryptR, p: f.scryptP };
    case "argon2id":
      return {
        type: "argon2id",
        memoryKib: f.argonMemoryKib,
        iterations: f.argonIterations,
        parallelism: f.argonParallelism,
      };
    case "openssl":
      return { type: "openssl" };
  }
}

/**
 * Changes only the direction: the input stays (e.g. plaintext typed while in
 * Decrypt). Encodings follow their roles (plaintext vs ciphertext). Going to
 * encrypt clears the IV so a fresh one is generated (never reuse a nonce).
 */
export function setDirection(f: EncryptionForm, direction: Direction): EncryptionForm {
  if (direction === f.direction) return f;
  const next = { ...f, direction, inputEncoding: f.outputEncoding, outputEncoding: f.inputEncoding };
  return direction === "encrypt" ? { ...next, iv: "" } : next;
}

/**
 * The swap button: flips encrypt <-> decrypt, feeding the output back in as
 * input so a round trip is one click; without an output the input is kept. When going to decrypt, generated IV/salt are
 * carried over; when going to encrypt, the IV is cleared so a fresh one is
 * generated (never reuse a nonce).
 */
export function switchDirection(f: EncryptionForm, last: CryptoResponse | null): EncryptionForm {
  const direction: Direction = f.direction === "encrypt" ? "decrypt" : "encrypt";
  const next: EncryptionForm = {
    ...f,
    direction,
    input: last?.output ?? f.input,
    inputEncoding: f.outputEncoding,
    outputEncoding: f.inputEncoding,
  };

  if (direction === "encrypt") return { ...next, iv: "" };

  if (last?.ivHex && !f.ivPrepended && !ivIsDerived(f)) {
    Object.assign(next, { iv: last.ivHex, ivEncoding: "hex" });
  }
  if (last?.saltHex && f.keySource === "passphrase" && f.kdf !== "openssl") {
    Object.assign(next, { salt: last.saltHex, saltEncoding: "hex" });
  }
  return next;
}

/**
 * Random IV / salt generated by an encryption that the output does not carry
 * (an explicit IV, a KDF salt): needed to decrypt, so they must be copyable.
 */
export function generatedValues(f: EncryptionForm, r: CryptoResponse | null): { label: string; hex: string }[] {
  if (!r || f.direction !== "encrypt") return [];
  const values: { label: string; hex: string }[] = [];
  if (r.ivHex && !f.ivPrepended && !ivIsDerived(f)) values.push({ label: "IV / Nonce", hex: r.ivHex });
  if (r.saltHex && f.keySource === "passphrase" && f.kdf !== "openssl") values.push({ label: "Salt", hex: r.saltHex });
  return values;
}

/**
 * The backend's error, said for this form: a bad padding or failed tag means a wrong
 * passphrase when the passphrase makes the key (and, for CryptoJS, the IV too).
 */
export function errorMessage(f: EncryptionForm, error: { code: string; message: string }): string {
  const passphrase = f.keySource === "passphrase";
  if (error.code === "badPadding" && passphrase) {
    return ivIsDerived(f)
      ? "Wrong passphrase, or this isn't CryptoJS / OpenSSL data."
      : "Wrong passphrase, salt or IV (bad padding).";
  }
  if (error.code === "authenticationFailed" && passphrase) {
    return "Wrong passphrase, salt, IV or AAD, or the data was changed.";
  }
  return error.message;
}

// ---- Hints ------------------------------------------------------------------

/** Decoded byte length of `value`, or null if it is not valid for `encoding`. */
export function byteLength(value: string, encoding: Encoding): number | null {
  if (encoding === "utf8") return new TextEncoder().encode(value).length;
  const s = value.replace(/\s+/g, "");
  if (encoding === "hex") return /^([0-9a-fA-F]{2})*$/.test(s) ? s.length / 2 : null;

  const alphabet = encoding === "base64" ? /^[A-Za-z0-9+/]*={0,2}$/ : /^[A-Za-z0-9\-_]*={0,2}$/;
  if (!alphabet.test(s)) return null;
  const body = s.replace(/=+$/, "");
  if (body.length % 4 === 1) return null;
  return Math.floor((body.length * 3) / 4);
}
