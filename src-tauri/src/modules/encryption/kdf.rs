//! Passphrase -> key (and for OpenSSL, IV) derivation.

use argon2::{Algorithm, Argon2, Version};
use md5::{Digest, Md5};
use sha2::{Sha256, Sha512};

use super::error::{CryptoError, Result};
use super::types::{HashAlg, KdfSpec};

#[derive(Debug, PartialEq, Eq)]
pub struct Derived {
    pub key: Vec<u8>,
    /// Only set by KDFs that also derive the IV (OpenSSL EVP_BytesToKey).
    pub iv: Option<Vec<u8>>,
}

/// Upper bounds on KDF cost. Work cannot be cancelled once started, so a typo
/// (an extra zero) would otherwise hang the tool for minutes or abort the app
/// when the memory cannot be allocated. Each is far above common settings.
pub const MAX_PBKDF2_ITERATIONS: u32 = 10_000_000;
/// scrypt (128 · r · 2^log2N bytes) and Argon2id memory: 1 GiB.
pub const MAX_MEMORY_BYTES: u64 = 1 << 30;
pub const MAX_ARGON2_ITERATIONS: u32 = 100;
pub const MAX_PARALLELISM: u32 = 16;

fn check_cost(kdf: &KdfSpec) -> Result<()> {
    let too_costly = |what: String| Err(CryptoError::InvalidParams(format!("{what}: refused so a typo can't hang the app")));
    match *kdf {
        KdfSpec::Pbkdf2 { iterations, .. } if iterations > MAX_PBKDF2_ITERATIONS => {
            too_costly(format!("PBKDF2 iterations above {MAX_PBKDF2_ITERATIONS}"))
        }
        KdfSpec::Scrypt { log_n, r, p } => {
            // log₂N is capped first so the shift below cannot overflow even a u128.
            if log_n > 40 || (128u128 * r as u128) << log_n > MAX_MEMORY_BYTES as u128 {
                too_costly(format!("scrypt memory (128 · r · 2^log₂N) above {} MiB", MAX_MEMORY_BYTES >> 20))
            } else if p > MAX_PARALLELISM {
                too_costly(format!("scrypt p above {MAX_PARALLELISM}"))
            } else {
                Ok(())
            }
        }
        KdfSpec::Argon2id { memory_kib, iterations, parallelism } => {
            if memory_kib as u64 * 1024 > MAX_MEMORY_BYTES {
                too_costly(format!("Argon2id memory above {} KiB (1 GiB)", MAX_MEMORY_BYTES >> 10))
            } else if iterations > MAX_ARGON2_ITERATIONS {
                too_costly(format!("Argon2id iterations above {MAX_ARGON2_ITERATIONS}"))
            } else if parallelism > MAX_PARALLELISM {
                too_costly(format!("Argon2id parallelism above {MAX_PARALLELISM}"))
            } else {
                Ok(())
            }
        }
        _ => Ok(()),
    }
}

pub fn derive(kdf: KdfSpec, passphrase: &[u8], salt: &[u8], key_len: usize, iv_len: usize) -> Result<Derived> {
    check_cost(&kdf)?;
    let mut key = vec![0u8; key_len];
    match kdf {
        KdfSpec::Pbkdf2 { hash, iterations } => {
            if iterations == 0 {
                return Err(CryptoError::InvalidParams("PBKDF2 iterations must be at least 1".into()));
            }
            match hash {
                HashAlg::Sha256 => pbkdf2::pbkdf2_hmac::<Sha256>(passphrase, salt, iterations, &mut key),
                HashAlg::Sha512 => pbkdf2::pbkdf2_hmac::<Sha512>(passphrase, salt, iterations, &mut key),
            }
        }
        KdfSpec::Scrypt { log_n, r, p } => {
            let params = scrypt::Params::new(log_n, r, p, key_len).map_err(params_err("scrypt"))?;
            scrypt::scrypt(passphrase, salt, &params, &mut key).map_err(params_err("scrypt"))?;
        }
        KdfSpec::Argon2id { memory_kib, iterations, parallelism } => {
            let params = argon2::Params::new(memory_kib, iterations, parallelism, Some(key_len))
                .map_err(params_err("Argon2id"))?;
            Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
                .hash_password_into(passphrase, salt, &mut key)
                .map_err(params_err("Argon2id"))?;
        }
        KdfSpec::OpensslEvp => {
            let (key, iv) = evp_bytes_to_key(passphrase, salt, key_len, iv_len);
            return Ok(Derived { key, iv: Some(iv) });
        }
    }
    Ok(Derived { key, iv: None })
}

/// OpenSSL's legacy EVP_BytesToKey with MD5 and one iteration
/// (what `openssl enc` < 1.1 and CryptoJS use by default).
fn evp_bytes_to_key(passphrase: &[u8], salt: &[u8], key_len: usize, iv_len: usize) -> (Vec<u8>, Vec<u8>) {
    let total = key_len + iv_len;
    let mut out = Vec::with_capacity(total + 16);
    let mut prev: Vec<u8> = Vec::new();
    while out.len() < total {
        let mut md5 = Md5::new();
        md5.update(&prev);
        md5.update(passphrase);
        md5.update(salt);
        prev = md5.finalize().to_vec();
        out.extend_from_slice(&prev);
    }
    let iv = out[key_len..total].to_vec();
    out.truncate(key_len);
    (out, iv)
}

fn params_err<E: std::fmt::Display>(name: &'static str) -> impl Fn(E) -> CryptoError {
    move |e| CryptoError::InvalidParams(format!("{name}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key_hex(kdf: KdfSpec, pass: &str, salt: &str) -> String {
        hex::encode(derive(kdf, pass.as_bytes(), salt.as_bytes(), 32, 16).unwrap().key)
    }

    #[test]
    fn refuses_costs_that_would_hang_or_exhaust_memory() {
        let err = |kdf: KdfSpec| derive(kdf, b"p", b"salt", 32, 16).unwrap_err().to_string();
        assert!(err(KdfSpec::Pbkdf2 { hash: HashAlg::Sha256, iterations: MAX_PBKDF2_ITERATIONS + 1 }).contains("PBKDF2 iterations"));
        // 128 · 8 · 2^21 = 2 GiB; log₂N = 30 was accepted by the scrypt crate (1 TiB).
        assert!(err(KdfSpec::Scrypt { log_n: 21, r: 8, p: 1 }).contains("scrypt memory"));
        assert!(err(KdfSpec::Scrypt { log_n: 30, r: 8, p: 1 }).contains("scrypt memory"));
        assert!(err(KdfSpec::Scrypt { log_n: 255, r: u32::MAX, p: 1 }).contains("scrypt memory"));
        assert!(err(KdfSpec::Scrypt { log_n: 10, r: 8, p: 17 }).contains("scrypt p"));
        assert!(err(KdfSpec::Argon2id { memory_kib: u32::MAX, iterations: 3, parallelism: 1 }).contains("Argon2id memory"));
        assert!(err(KdfSpec::Argon2id { memory_kib: 19456, iterations: 101, parallelism: 1 }).contains("Argon2id iterations"));
    }

    #[test]
    fn accepts_the_largest_allowed_scrypt_cost_check() {
        // 128 · 8 · 2^20 = exactly 1 GiB is allowed (only checked, not derived: that would take seconds).
        assert!(check_cost(&KdfSpec::Scrypt { log_n: 20, r: 8, p: 1 }).is_ok());
        assert!(check_cost(&KdfSpec::Argon2id { memory_kib: 1 << 20, iterations: 3, parallelism: 4 }).is_ok());
    }

    #[test]
    fn pbkdf2_sha256_matches_rfc7914() {
        let kdf = KdfSpec::Pbkdf2 { hash: HashAlg::Sha256, iterations: 1 };
        assert_eq!(
            key_hex(kdf, "passwd", "salt"),
            "55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc"
        );
    }

    #[test]
    fn pbkdf2_sha512_matches_node() {
        let kdf = KdfSpec::Pbkdf2 { hash: HashAlg::Sha512, iterations: 1000 };
        assert_eq!(
            key_hex(kdf, "password", "salt"),
            "afe6c5530785b6cc6b1c6453384731bd5ee432ee549fd42fb6695779ad8a1c5b"
        );
    }

    #[test]
    fn scrypt_matches_rfc7914() {
        let kdf = KdfSpec::Scrypt { log_n: 10, r: 8, p: 16 };
        assert_eq!(
            key_hex(kdf, "password", "NaCl"),
            "fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b373162"
        );
    }

    #[test]
    fn argon2id_is_deterministic_and_salt_sensitive() {
        let kdf = KdfSpec::Argon2id { memory_kib: 64, iterations: 1, parallelism: 1 };
        let a = key_hex(kdf, "pw", "saltsalt");
        assert_eq!(a, key_hex(kdf, "pw", "saltsalt"));
        assert_ne!(a, key_hex(kdf, "pw", "saltpepper"));
    }

    #[test]
    fn evp_bytes_to_key_matches_openssl() {
        // openssl enc -aes-256-cbc -md md5 -S 0102030405060708 -pass pass:secret -P
        let salt = hex::decode("0102030405060708").unwrap();
        let d = derive(KdfSpec::OpensslEvp, b"secret", &salt, 32, 16).unwrap();
        assert_eq!(
            hex::encode(d.key),
            "c9e5a1bd216dbe1317e230cef48f38ee7f0e17ad64022144bccec4a1aa2879ab"
        );
        assert_eq!(hex::encode(d.iv.unwrap()), "e24b32bbbc4ef02ecbcb6576523ad893");
    }

    #[test]
    fn rejects_invalid_params() {
        let zero_iter = KdfSpec::Pbkdf2 { hash: HashAlg::Sha256, iterations: 0 };
        assert!(derive(zero_iter, b"p", b"salt", 32, 0).is_err());

        let short_salt = KdfSpec::Argon2id { memory_kib: 64, iterations: 1, parallelism: 1 };
        assert!(derive(short_salt, b"p", b"abc", 32, 0).is_err());
    }
}
