//! Turns a `CryptoRequest` into a result: decodes inputs, resolves key
//! material, handles IV/salt framing, then calls the cipher.

use crate::common::encoding;
use crate::common::random::random_bytes;

use super::error::{CryptoError, Result};
use super::kdf::{self, Derived};
use super::types::{CipherSpec, CryptoRequest, CryptoResponse, Direction, Encoded, IvSpec, KdfSpec, KeySpec};

const OPENSSL_MAGIC: &[u8] = b"Salted__";
const OPENSSL_SALT_LEN: usize = 8;
const DEFAULT_SALT_LEN: usize = 16;

pub fn run(req: &CryptoRequest) -> Result<CryptoResponse> {
    let input = decode_field("input", &req.input)?;
    let aad = match &req.aad {
        Some(aad) => decode_field("AAD", aad)?,
        None => Vec::new(),
    };

    let result = match req.direction {
        Direction::Encrypt => encrypt(req, &input, &aad)?,
        Direction::Decrypt => decrypt(req, &input, &aad)?,
    };

    Ok(CryptoResponse {
        output: encoding::encode(&result.data, req.output_encoding).map_err(CryptoError::encoding("output"))?,
        iv_hex: (!result.iv.is_empty()).then(|| hex::encode(&result.iv)),
        salt_hex: result.salt.map(hex::encode),
    })
}

struct Outcome {
    data: Vec<u8>,
    iv: Vec<u8>,
    salt: Option<Vec<u8>>,
}

fn encrypt(req: &CryptoRequest, plaintext: &[u8], aad: &[u8]) -> Result<Outcome> {
    let cipher = req.cipher;
    let (material, salt) = match &req.key {
        KeySpec::Raw { key } => (raw_key(key)?, None),
        KeySpec::Passphrase { passphrase, kdf, salt } => {
            let salt = match (kdf, decode_optional("salt", salt.as_ref())?) {
                (KdfSpec::OpensslEvp, _) => random_bytes(OPENSSL_SALT_LEN),
                (_, Some(salt)) => salt,
                (_, None) => random_bytes(DEFAULT_SALT_LEN),
            };
            (derive(cipher, *kdf, passphrase, &salt)?, Some(salt))
        }
    };

    let iv = match material.iv {
        Some(iv) => iv,
        None => match &req.iv {
            IvSpec::Explicit { iv } if !iv.value.trim().is_empty() => decode_field("IV", iv)?,
            _ => random_bytes(cipher.iv_len()),
        },
    };

    let ciphertext = cipher.encrypt(&material.key, &iv, aad, plaintext)?;

    let data = if is_openssl(&req.key) {
        [OPENSSL_MAGIC, salt.as_deref().unwrap_or_default(), &ciphertext[..]].concat()
    } else if matches!(req.iv, IvSpec::Prepended) {
        [&iv[..], &ciphertext[..]].concat()
    } else {
        ciphertext
    };

    Ok(Outcome { data, iv, salt })
}

fn decrypt(req: &CryptoRequest, data: &[u8], aad: &[u8]) -> Result<Outcome> {
    let cipher = req.cipher;
    let (material, salt, body) = match &req.key {
        KeySpec::Raw { key } => (raw_key(key)?, None, data),
        KeySpec::Passphrase { passphrase, kdf: KdfSpec::OpensslEvp, .. } => {
            let (salt, body) = split_openssl(data)?;
            (derive(cipher, KdfSpec::OpensslEvp, passphrase, salt)?, Some(salt.to_vec()), body)
        }
        KeySpec::Passphrase { passphrase, kdf, salt } => {
            let salt = decode_optional("salt", salt.as_ref())?.ok_or(CryptoError::Missing("salt"))?;
            (derive(cipher, *kdf, passphrase, &salt)?, Some(salt), data)
        }
    };

    let (iv, body) = match material.iv {
        Some(iv) => (iv, body),
        None => take_iv(&req.iv, cipher.iv_len(), body)?,
    };

    let plaintext = cipher.decrypt(&material.key, &iv, aad, body)?;
    Ok(Outcome { data: plaintext, iv, salt })
}

fn raw_key(key: &Encoded) -> Result<Derived> {
    Ok(Derived { key: decode_field("key", key)?, iv: None })
}

fn derive(cipher: CipherSpec, kdf: KdfSpec, passphrase: &str, salt: &[u8]) -> Result<Derived> {
    if passphrase.is_empty() {
        return Err(CryptoError::Missing("passphrase"));
    }
    kdf::derive(kdf, passphrase.as_bytes(), salt, cipher.key_len(), cipher.iv_len())
}

fn take_iv<'a>(spec: &IvSpec, iv_len: usize, data: &'a [u8]) -> Result<(Vec<u8>, &'a [u8])> {
    if iv_len == 0 {
        return Ok((Vec::new(), data));
    }
    match spec {
        IvSpec::Prepended => {
            if data.len() < iv_len {
                return Err(CryptoError::InvalidData(format!(
                    "data is shorter than the {iv_len}-byte prepended IV/nonce"
                )));
            }
            let (iv, rest) = data.split_at(iv_len);
            Ok((iv.to_vec(), rest))
        }
        IvSpec::Explicit { iv } if iv.value.trim().is_empty() => Err(CryptoError::Missing("IV/nonce")),
        IvSpec::Explicit { iv } => Ok((decode_field("IV", iv)?, data)),
    }
}

fn split_openssl(data: &[u8]) -> Result<(&[u8], &[u8])> {
    data.strip_prefix(OPENSSL_MAGIC)
        .filter(|rest| rest.len() >= OPENSSL_SALT_LEN)
        .map(|rest| rest.split_at(OPENSSL_SALT_LEN))
        .ok_or_else(|| CryptoError::InvalidData("data is not in OpenSSL format (missing \"Salted__\" header)".into()))
}

fn is_openssl(key: &KeySpec) -> bool {
    matches!(key, KeySpec::Passphrase { kdf: KdfSpec::OpensslEvp, .. })
}

fn decode_field(field: &'static str, value: &Encoded) -> Result<Vec<u8>> {
    encoding::decode(&value.value, value.encoding).map_err(CryptoError::encoding(field))
}

fn decode_optional(field: &'static str, value: Option<&Encoded>) -> Result<Option<Vec<u8>>> {
    match value {
        Some(v) if !v.value.trim().is_empty() => decode_field(field, v).map(Some),
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::encoding::Encoding;
    use crate::modules::encryption::types::{AesKeySize, AesMode, HashAlg};

    const K256: &str = "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4";

    fn enc(value: &str, encoding: Encoding) -> Encoded {
        Encoded { value: value.into(), encoding }
    }

    fn aes256(mode: AesMode) -> CipherSpec {
        CipherSpec::Aes { key_size: AesKeySize::Aes256, mode }
    }

    fn request(direction: Direction, cipher: CipherSpec, key: KeySpec, iv: IvSpec, input: Encoded, out: Encoding) -> CryptoRequest {
        CryptoRequest { direction, cipher, key, iv, aad: None, input, output_encoding: out }
    }

    fn raw(hex_key: &str) -> KeySpec {
        KeySpec::Raw { key: enc(hex_key, Encoding::Hex) }
    }

    fn passphrase(kdf: KdfSpec, salt: Option<Encoded>) -> KeySpec {
        KeySpec::Passphrase { passphrase: "secret".into(), kdf, salt }
    }

    /// Encrypts `plaintext`, then decrypts the output with the same settings
    /// (plus any generated salt/IV) and returns the recovered text.
    fn round_trip(cipher: CipherSpec, key: KeySpec, iv: IvSpec, plaintext: &str) -> String {
        let encrypted = run(&request(
            Direction::Encrypt, cipher, key.clone(), iv.clone(),
            enc(plaintext, Encoding::Utf8), Encoding::Base64,
        ))
        .unwrap();

        let key = match key {
            KeySpec::Passphrase { passphrase, kdf, .. } => KeySpec::Passphrase {
                passphrase,
                kdf,
                salt: encrypted.salt_hex.as_deref().map(|s| enc(s, Encoding::Hex)),
            },
            raw => raw,
        };
        let iv = match iv {
            IvSpec::Explicit { .. } => IvSpec::Explicit {
                iv: enc(encrypted.iv_hex.as_deref().unwrap_or(""), Encoding::Hex),
            },
            prepended => prepended,
        };

        run(&request(
            Direction::Decrypt, cipher, key, iv,
            enc(&encrypted.output, Encoding::Base64), Encoding::Utf8,
        ))
        .unwrap()
        .output
    }

    #[test]
    fn decrypts_node_gcm_format() {
        // Node.js: base64(iv | ciphertext | tag), AAD "hdr".
        let mut req = request(
            Direction::Decrypt,
            aes256(AesMode::Gcm),
            raw(K256),
            IvSpec::Prepended,
            enc("yv66vvrO263eyviIz0KEHIBmphTk8h616pnmjYzuX9q/cydTtJTO", Encoding::Base64),
            Encoding::Utf8,
        );
        req.aad = Some(enc("hdr", Encoding::Utf8));

        let res = run(&req).unwrap();
        assert_eq!(res.output, "hello world");
        assert_eq!(res.iv_hex.as_deref(), Some("cafebabefacedbaddecaf888"));
    }

    #[test]
    fn decrypts_openssl_cryptojs_format() {
        // printf 'hello world' | openssl enc -aes-256-cbc -md md5 -pass pass:secret (salt 0102..08)
        let req = request(
            Direction::Decrypt,
            aes256(AesMode::Cbc),
            passphrase(KdfSpec::OpensslEvp, None),
            IvSpec::Prepended, // ignored: IV is derived
            enc("U2FsdGVkX18BAgMEBQYHCDgayERkxXibMuUh6ooXMww=", Encoding::Base64),
            Encoding::Utf8,
        );
        let res = run(&req).unwrap();
        assert_eq!(res.output, "hello world");
        assert_eq!(res.salt_hex.as_deref(), Some("0102030405060708"));
    }

    #[test]
    fn openssl_encrypt_output_has_salted_header() {
        let res = run(&request(
            Direction::Encrypt, aes256(AesMode::Cbc), passphrase(KdfSpec::OpensslEvp, None),
            IvSpec::Prepended, enc("hi", Encoding::Utf8), Encoding::Base64,
        ))
        .unwrap();
        assert!(res.output.starts_with("U2FsdGVkX1")); // base64 of "Salted__"
    }

    #[test]
    fn round_trips_across_key_and_iv_options() {
        let kdfs = [
            KdfSpec::Pbkdf2 { hash: HashAlg::Sha256, iterations: 1000 },
            KdfSpec::Scrypt { log_n: 4, r: 8, p: 1 },
            KdfSpec::Argon2id { memory_kib: 64, iterations: 1, parallelism: 1 },
            KdfSpec::OpensslEvp,
        ];
        let ciphers = [
            aes256(AesMode::Gcm), aes256(AesMode::Cbc), aes256(AesMode::Ctr), aes256(AesMode::Ecb),
            CipherSpec::ChaCha20Poly1305, CipherSpec::XChaCha20Poly1305,
        ];
        let ivs = [IvSpec::Prepended, IvSpec::Explicit { iv: enc("", Encoding::Hex) }];
        let text = "Xin chào, Polyshim! 🔐";

        for cipher in ciphers {
            for iv in &ivs {
                assert_eq!(round_trip(cipher, raw(K256), iv.clone(), text), text, "{cipher:?} raw {iv:?}");
                for kdf in kdfs {
                    assert_eq!(
                        round_trip(cipher, passphrase(kdf, None), iv.clone(), text),
                        text,
                        "{cipher:?} {kdf:?} {iv:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn uses_provided_salt_and_iv() {
        let res = run(&request(
            Direction::Encrypt,
            aes256(AesMode::Gcm),
            passphrase(KdfSpec::Pbkdf2 { hash: HashAlg::Sha256, iterations: 1 }, Some(enc("00112233", Encoding::Hex))),
            IvSpec::Explicit { iv: enc("cafebabefacedbaddecaf888", Encoding::Hex) },
            enc("x", Encoding::Utf8),
            Encoding::Hex,
        ))
        .unwrap();
        assert_eq!(res.salt_hex.as_deref(), Some("00112233"));
        assert_eq!(res.iv_hex.as_deref(), Some("cafebabefacedbaddecaf888"));
        assert_eq!(res.output.len(), (1 + 16) * 2); // ciphertext | tag, no prepended IV
    }

    #[test]
    fn wrong_key_fails_authentication() {
        let encrypted = run(&request(
            Direction::Encrypt, aes256(AesMode::Gcm), raw(K256), IvSpec::Prepended,
            enc("secret", Encoding::Utf8), Encoding::Base64,
        ))
        .unwrap();
        let err = run(&request(
            Direction::Decrypt, aes256(AesMode::Gcm), raw(&"00".repeat(32)), IvSpec::Prepended,
            enc(&encrypted.output, Encoding::Base64), Encoding::Utf8,
        ))
        .unwrap_err();
        assert!(matches!(err, CryptoError::AuthenticationFailed));
    }

    #[test]
    fn reports_missing_and_malformed_inputs() {
        let decrypt = |key: KeySpec, iv: IvSpec, input: Encoded| {
            run(&request(Direction::Decrypt, aes256(AesMode::Cbc), key, iv, input, Encoding::Utf8)).unwrap_err()
        };
        let pbkdf2 = KdfSpec::Pbkdf2 { hash: HashAlg::Sha256, iterations: 1 };

        assert!(matches!(
            decrypt(passphrase(pbkdf2, None), IvSpec::Prepended, enc("00", Encoding::Hex)),
            CryptoError::Missing("salt")
        ));
        assert!(matches!(
            decrypt(raw(K256), IvSpec::Explicit { iv: enc(" ", Encoding::Hex) }, enc("00", Encoding::Hex)),
            CryptoError::Missing("IV/nonce")
        ));
        assert!(matches!(
            decrypt(raw(K256), IvSpec::Prepended, enc("0011", Encoding::Hex)),
            CryptoError::InvalidData(_)
        ));
        assert!(matches!(
            decrypt(raw("zz"), IvSpec::Prepended, enc("00", Encoding::Hex)),
            CryptoError::Encoding { field: "key", .. }
        ));
        assert!(matches!(
            decrypt(passphrase(KdfSpec::OpensslEvp, None), IvSpec::Prepended, enc("00", Encoding::Hex)),
            CryptoError::InvalidData(_)
        ));
    }

    #[test]
    fn binary_plaintext_cannot_be_shown_as_utf8() {
        let encrypted = run(&request(
            Direction::Encrypt, aes256(AesMode::Ctr), raw(K256), IvSpec::Prepended,
            enc("ff", Encoding::Hex), Encoding::Hex,
        ))
        .unwrap();
        let err = run(&request(
            Direction::Decrypt, aes256(AesMode::Ctr), raw(K256), IvSpec::Prepended,
            enc(&encrypted.output, Encoding::Hex), Encoding::Utf8,
        ))
        .unwrap_err();
        assert!(matches!(err, CryptoError::Encoding { field: "output", .. }));
    }
}
