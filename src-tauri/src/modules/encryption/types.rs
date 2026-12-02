//! Request/response contract with the frontend.
//! Mirrored in `src/modules/encryption/model/types.ts`; keep both in sync.

use serde::{Deserialize, Serialize};

use crate::common::encoding::Encoding;

/// A value as typed by the user, plus how to turn it into bytes.
#[derive(Debug, Clone, Deserialize)]
pub struct Encoded {
    pub value: String,
    pub encoding: Encoding,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Encrypt,
    Decrypt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(try_from = "u16")]
pub enum AesKeySize {
    Aes128,
    Aes192,
    Aes256,
}

impl AesKeySize {
    pub fn bytes(self) -> usize {
        match self {
            AesKeySize::Aes128 => 16,
            AesKeySize::Aes192 => 24,
            AesKeySize::Aes256 => 32,
        }
    }
}

impl TryFrom<u16> for AesKeySize {
    type Error = String;

    fn try_from(bits: u16) -> Result<Self, Self::Error> {
        match bits {
            128 => Ok(AesKeySize::Aes128),
            192 => Ok(AesKeySize::Aes192),
            256 => Ok(AesKeySize::Aes256),
            other => Err(format!("unsupported AES key size: {other} bits")),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AesMode {
    Gcm,
    Cbc,
    Ctr,
    Ecb,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(tag = "type")]
pub enum CipherSpec {
    #[serde(rename = "aes", rename_all = "camelCase")]
    Aes { key_size: AesKeySize, mode: AesMode },
    #[serde(rename = "chacha20-poly1305")]
    ChaCha20Poly1305,
    #[serde(rename = "xchacha20-poly1305")]
    XChaCha20Poly1305,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HashAlg {
    Sha256,
    Sha512,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(tag = "type")]
pub enum KdfSpec {
    #[serde(rename = "pbkdf2")]
    Pbkdf2 { hash: HashAlg, iterations: u32 },
    #[serde(rename = "scrypt", rename_all = "camelCase")]
    Scrypt { log_n: u8, r: u32, p: u32 },
    #[serde(rename = "argon2id", rename_all = "camelCase")]
    Argon2id {
        memory_kib: u32,
        iterations: u32,
        parallelism: u32,
    },
    /// OpenSSL `enc` / CryptoJS passphrase mode: EVP_BytesToKey (MD5, 1 round),
    /// derives key and IV; data is wrapped as `"Salted__" | salt(8) | ciphertext`.
    #[serde(rename = "openssl")]
    OpensslEvp,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum KeySpec {
    Raw {
        key: Encoded,
    },
    Passphrase {
        passphrase: String,
        kdf: KdfSpec,
        /// Required to decrypt. Generated when encrypting and left empty.
        /// Ignored by `openssl`, which stores the salt in the data.
        #[serde(default)]
        salt: Option<Encoded>,
    },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum IvSpec {
    /// IV/nonce is the first bytes of the ciphertext.
    Prepended,
    /// IV/nonce is given separately. Generated when encrypting and left empty.
    Explicit { iv: Encoded },
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CryptoRequest {
    pub direction: Direction,
    pub cipher: CipherSpec,
    pub key: KeySpec,
    pub iv: IvSpec,
    #[serde(default)]
    pub aad: Option<Encoded>,
    pub input: Encoded,
    pub output_encoding: Encoding,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CryptoResponse {
    pub output: String,
    /// IV/nonce actually used (hex), so generated values can be shown.
    pub iv_hex: Option<String>,
    /// Salt actually used (hex), for passphrase keys.
    pub salt_hex: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Same shape the frontend's `buildRequest` produces.
    #[test]
    fn deserializes_frontend_request() {
        let json = serde_json::json!({
            "direction": "decrypt",
            "cipher": { "type": "aes", "keySize": 256, "mode": "gcm" },
            "key": {
                "type": "passphrase",
                "passphrase": "secret",
                "kdf": { "type": "argon2id", "memoryKib": 19456, "iterations": 2, "parallelism": 1 },
                "salt": { "value": "00ff", "encoding": "hex" }
            },
            "iv": { "type": "explicit", "iv": { "value": "AAEC", "encoding": "base64" } },
            "aad": null,
            "input": { "value": "abc", "encoding": "base64url" },
            "outputEncoding": "utf8"
        });
        let req: CryptoRequest = serde_json::from_value(json).unwrap();

        assert_eq!(req.direction, Direction::Decrypt);
        assert_eq!(
            req.cipher,
            CipherSpec::Aes { key_size: AesKeySize::Aes256, mode: AesMode::Gcm }
        );
        assert!(matches!(
            req.key,
            KeySpec::Passphrase {
                kdf: KdfSpec::Argon2id { memory_kib: 19456, iterations: 2, parallelism: 1 },
                ..
            }
        ));
        assert!(matches!(req.iv, IvSpec::Explicit { .. }));
        assert_eq!(req.output_encoding, Encoding::Utf8);
    }

    #[test]
    fn deserializes_simple_variants() {
        let cipher: CipherSpec =
            serde_json::from_value(serde_json::json!({ "type": "xchacha20-poly1305" })).unwrap();
        assert_eq!(cipher, CipherSpec::XChaCha20Poly1305);

        let kdf: KdfSpec = serde_json::from_value(serde_json::json!({ "type": "openssl" })).unwrap();
        assert_eq!(kdf, KdfSpec::OpensslEvp);

        let iv: IvSpec = serde_json::from_value(serde_json::json!({ "type": "prepended" })).unwrap();
        assert!(matches!(iv, IvSpec::Prepended));
    }

    #[test]
    fn rejects_unknown_aes_key_size() {
        let res: Result<CipherSpec, _> = serde_json::from_value(
            serde_json::json!({ "type": "aes", "keySize": 512, "mode": "cbc" }),
        );
        assert!(res.is_err());
    }
}
