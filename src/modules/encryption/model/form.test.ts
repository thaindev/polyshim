import { describe, expect, it } from "vitest";
import { cipherInfo } from "./catalog";
import {
  DEFAULT_FORM,
  type EncryptionForm,
  buildRequest,
  byteLength,
  canRun,
  errorMessage,
  generatedValues,
  kdfParamsError,
  setDirection,
  switchDirection,
} from "./form";
import { FORMATS, formatById, selectFormat, suggestFormat } from "./formats";

const form = (patch: Partial<EncryptionForm> = {}): EncryptionForm => ({ ...DEFAULT_FORM, ...patch });

describe("buildRequest", () => {
  it("builds an AES raw-key request with prepended IV", () => {
    const req = buildRequest(form({ aesMode: "gcm", keySource: "raw", key: "00ff", input: "abc" }));
    expect(req).toEqual({
      direction: "decrypt",
      cipher: { type: "aes", keySize: 256, mode: "gcm" },
      key: { type: "raw", key: { value: "00ff", encoding: "hex" } },
      iv: { type: "prepended" },
      aad: null,
      input: { value: "abc", encoding: "base64" },
      outputEncoding: "utf8",
    });
  });

  it("builds ChaCha and explicit IV", () => {
    const req = buildRequest(
      form({ algorithm: "xchacha20-poly1305", ivPrepended: false, iv: "AAEC", ivEncoding: "base64" }),
    );
    expect(req.cipher).toEqual({ type: "xchacha20-poly1305" });
    expect(req.iv).toEqual({ type: "explicit", iv: { value: "AAEC", encoding: "base64" } });
  });

  it.each([
    ["pbkdf2", { type: "pbkdf2", hash: "sha256", iterations: 600000 }],
    ["scrypt", { type: "scrypt", logN: 17, r: 8, p: 1 }],
    ["argon2id", { type: "argon2id", memoryKib: 19456, iterations: 2, parallelism: 1 }],
    ["openssl", { type: "openssl" }],
  ] as const)("builds %s passphrase key", (kdf, expected) => {
    const req = buildRequest(form({ keySource: "passphrase", passphrase: "pw", kdf, salt: "0011" }));
    expect(req.key).toEqual({
      type: "passphrase",
      passphrase: "pw",
      kdf: expected,
      salt: kdf === "openssl" ? null : { value: "0011", encoding: "hex" },
    });
  });

  it("sends empty salt as null so the backend generates one", () => {
    const req = buildRequest(form({ keySource: "passphrase", passphrase: "pw", kdf: "pbkdf2", salt: "  " }));
    expect(req.key).toMatchObject({ salt: null });
  });

  it("sends AAD only for AEAD ciphers", () => {
    expect(buildRequest(form({ aad: "hdr", aesMode: "gcm" })).aad).toEqual({ value: "hdr", encoding: "utf8" });
    expect(buildRequest(form({ aad: "hdr", aesMode: "cbc" })).aad).toBeNull();
  });
});

describe("canRun", () => {
  it("needs input and a key or passphrase", () => {
    expect(canRun(form())).toBe(false);
    expect(canRun(form({ input: "x", keySource: "raw" }))).toBe(false);
    expect(canRun(form({ input: "x", keySource: "raw", key: "00" }))).toBe(true);
    expect(canRun(form({ input: "x", keySource: "passphrase" }))).toBe(false);
    expect(canRun(form({ input: "x", keySource: "passphrase", passphrase: "p" }))).toBe(true);
  });
});

describe("switchDirection", () => {
  const result = { output: "OUT", ivHex: "aabb", saltHex: "ccdd" };

  it("feeds output back as input and swaps encodings", () => {
    const next = switchDirection(form({ direction: "decrypt", input: "IN" }), result);
    expect(next).toMatchObject({ direction: "encrypt", input: "OUT", inputEncoding: "utf8", outputEncoding: "base64" });
  });

  it("clears the IV when switching to encrypt", () => {
    expect(switchDirection(form({ iv: "1234", ivPrepended: false }), result).iv).toBe("");
  });

  it("carries generated IV and salt when switching to decrypt", () => {
    const next = switchDirection(
      form({ direction: "encrypt", ivPrepended: false, keySource: "passphrase", kdf: "argon2id" }),
      result,
    );
    expect(next).toMatchObject({ direction: "decrypt", iv: "aabb", ivEncoding: "hex", salt: "ccdd" });
  });

  it("does not carry IV/salt for OpenSSL format, which embeds them", () => {
    const next = switchDirection(
      form({ direction: "encrypt", ivPrepended: false, keySource: "passphrase", kdf: "openssl" }),
      result,
    );
    expect(next).toMatchObject({ iv: "", salt: "" });
  });

  it("keeps the input when there is no result", () => {
    // E.g. plaintext typed while still in Decrypt mode (the default).
    const next = switchDirection(form({ direction: "decrypt", input: "secret text" }), null);
    expect(next).toMatchObject({ direction: "encrypt", input: "secret text", inputEncoding: "utf8" });
  });
});

describe("setDirection", () => {
  it("changes only the direction and encodings, keeping the input", () => {
    const next = setDirection(form({ direction: "decrypt", input: "typed text" }), "encrypt");
    expect(next).toMatchObject({ direction: "encrypt", input: "typed text", inputEncoding: "utf8", outputEncoding: "base64" });
  });

  it("clears the IV when going to encrypt, and ignores the current direction", () => {
    expect(setDirection(form({ direction: "decrypt", iv: "1234" }), "encrypt").iv).toBe("");
    const f = form({ direction: "decrypt" });
    expect(setDirection(f, "decrypt")).toBe(f);
  });
});

describe("kdfParamsError", () => {
  it("explains an empty, fractional or out-of-range number instead of sending it", () => {
    const pass = { keySource: "passphrase" as const };
    expect(kdfParamsError(form({ ...pass, kdf: "pbkdf2", pbkdf2Iterations: NaN }))).toBe("Iterations must be a whole number from 0 to 4,294,967,295.");
    expect(kdfParamsError(form({ ...pass, kdf: "scrypt", scryptLogN: 300 }))).toMatch(/^log₂N must be a whole number from 0 to 255/);
    expect(kdfParamsError(form({ ...pass, kdf: "argon2id", argonParallelism: 1.5 }))).toMatch(/^Parallelism/);
    expect(kdfParamsError(form({ ...pass, kdf: "pbkdf2" }))).toBeNull();
    expect(kdfParamsError(form({ keySource: "raw", pbkdf2Iterations: NaN }))).toBeNull();
  });
});

describe("generatedValues", () => {
  const result = { output: "OUT", ivHex: "aabb", saltHex: "ccdd" };

  it("lists a generated IV and salt that the output does not carry", () => {
    const f = form({ direction: "encrypt", ivPrepended: false, keySource: "passphrase", kdf: "argon2id" });
    expect(generatedValues(f, result)).toEqual([
      { label: "IV / Nonce", hex: "aabb" },
      { label: "Salt", hex: "ccdd" },
    ]);
  });

  it("is empty when the output embeds them, when decrypting, or without a result", () => {
    expect(generatedValues(form({ direction: "encrypt", ivPrepended: true, keySource: "raw" }), result)).toEqual([]);
    expect(generatedValues(form({ direction: "encrypt", keySource: "passphrase", kdf: "openssl" }), result)).toEqual([]);
    expect(generatedValues(form({ direction: "decrypt", ivPrepended: false }), result)).toEqual([]);
    expect(generatedValues(form({ direction: "encrypt" }), null)).toEqual([]);
  });
});

describe("formats", () => {
  it("defaults to the CryptoJS / OpenSSL format with matching settings", () => {
    expect(DEFAULT_FORM.format).toBe("cryptojs");
    expect(DEFAULT_FORM).toMatchObject(formatById("cryptojs").settings);
  });

  it("applies a known format's settings", () => {
    const f = selectFormat(form({ aesMode: "ecb", keySource: "passphrase" }), "node-gcm");
    expect(f).toMatchObject({ format: "node-gcm", algorithm: "aes-256", aesMode: "gcm", keySource: "raw", ivPrepended: true });
  });

  it("keeps current values as the starting point for custom", () => {
    const f = selectFormat(selectFormat(form(), "node-gcm"), "custom");
    expect(f).toMatchObject({ format: "custom", aesMode: "gcm", keySource: "raw" });
  });

  it("has unique ids and details for every known format", () => {
    expect(new Set(FORMATS.map((f) => f.id)).size).toBe(FORMATS.length);
    for (const f of FORMATS.filter((f) => f.id !== "custom")) expect(f.details.length).toBeGreaterThan(0);
  });
});

describe("byteLength", () => {
  it.each([
    ["00ff 10", "hex", 3],
    ["0f0", "hex", null],
    ["zz", "hex", null],
    ["AAEC", "base64", 3],
    ["AAECAw==", "base64", 4],
    ["AAECAw", "base64url", 4],
    ["-_8", "base64url", 2],
    ["@@", "base64", null],
    ["A", "base64", null],
    ["chào", "utf8", 5],
  ] as const)("%s as %s -> %s", (value, enc, expected) => {
    expect(byteLength(value, enc)).toBe(expected);
  });
});

describe("cipherInfo", () => {
  it("describes AES modes", () => {
    expect(cipherInfo("aes-128", "cbc")).toMatchObject({ keyBytes: 16, ivBytes: 16, aead: false, padded: true });
    expect(cipherInfo("aes-192", "ecb")).toMatchObject({ keyBytes: 24, ivBytes: 0 });
    expect(cipherInfo("aes-256", "gcm")).toMatchObject({ keyBytes: 32, ivBytes: 12, aead: true });
    expect(cipherInfo("aes-256", "gcm").summary).toBe("AES-256-GCM · 16B tag appended");
  });

  it("describes ChaCha variants", () => {
    expect(cipherInfo("chacha20-poly1305", "gcm")).toMatchObject({ keyBytes: 32, ivBytes: 12, aead: true });
    expect(cipherInfo("xchacha20-poly1305", "gcm").ivBytes).toBe(24);
  });
});

describe("errorMessage", () => {
  const padding = { code: "badPadding", message: "bad padding: usually a wrong key or IV" };
  it("says wrong passphrase when the passphrase makes the key", () => {
    expect(errorMessage(DEFAULT_FORM, padding)).toBe("Wrong passphrase, or this isn't CryptoJS / OpenSSL data.");
    expect(errorMessage({ ...DEFAULT_FORM, format: "custom", kdf: "pbkdf2" }, padding)).toBe("Wrong passphrase, salt or IV (bad padding).");
    expect(errorMessage(DEFAULT_FORM, { code: "authenticationFailed", message: "authentication failed: …" })).toMatch(/^Wrong passphrase/);
  });

  it("otherwise keeps the backend's message", () => {
    expect(errorMessage({ ...DEFAULT_FORM, keySource: "raw" }, padding)).toBe(padding.message);
  });
});

describe("suggestFormat", () => {
  const nodeGcm = { ...selectFormat(DEFAULT_FORM, "node-gcm"), input: "U2FsdGVkX1+abc" };

  it("offers CryptoJS for Salted__ data read another way", () => {
    const s = suggestFormat(nodeGcm)!;
    expect(s.encoding).toBe("base64");
    expect(s.next).toMatchObject({ format: "cryptojs", keySource: "passphrase", kdf: "openssl", inputEncoding: "base64", input: "U2FsdGVkX1+abc" });
    // Hex, or CryptoJS data read as hex.
    expect(suggestFormat({ ...nodeGcm, input: "53616C7465645F5F00ff" })!.encoding).toBe("hex");
    expect(suggestFormat({ ...DEFAULT_FORM, input: "U2FsdGVkX1+abc", inputEncoding: "hex" })!.next.inputEncoding).toBe("base64");
  });

  it("says nothing when the form already reads it, for other data, or when encrypting", () => {
    expect(suggestFormat({ ...DEFAULT_FORM, input: " U2FsdGVkX1+abc\n" })).toBeNull();
    expect(suggestFormat({ ...nodeGcm, input: "AAECAwQ=" })).toBeNull();
    expect(suggestFormat({ ...nodeGcm, direction: "encrypt" })).toBeNull();
  });
});
