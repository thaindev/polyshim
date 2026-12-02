//! Raw cipher operations: bytes in, bytes out. Encoding, key derivation and
//! IV/salt framing live in `service`.

use aes::cipher::block_padding::Pkcs7;
use aes::cipher::{BlockDecryptMut, BlockEncryptMut, KeyInit, KeyIvInit, StreamCipher};
use aes::{Aes128, Aes192, Aes256};
use aes_gcm::aead::consts::U12;
use aes_gcm::aead::generic_array::GenericArray;
use aes_gcm::aead::{Aead, Payload};
use aes_gcm::AesGcm;
use chacha20poly1305::{ChaCha20Poly1305, XChaCha20Poly1305};

use super::error::{CryptoError, Result};
use super::types::{AesKeySize, AesMode, CipherSpec};

const AES_BLOCK: usize = 16;

/// Runs `$body` with `$C` bound to the concrete AES type for `$size`.
macro_rules! with_aes {
    ($size:expr, |$C:ident| $body:expr) => {
        match $size {
            AesKeySize::Aes128 => {
                type $C = Aes128;
                $body
            }
            AesKeySize::Aes192 => {
                type $C = Aes192;
                $body
            }
            AesKeySize::Aes256 => {
                type $C = Aes256;
                $body
            }
        }
    };
}

impl CipherSpec {
    pub fn key_len(self) -> usize {
        match self {
            CipherSpec::Aes { key_size, .. } => key_size.bytes(),
            CipherSpec::ChaCha20Poly1305 | CipherSpec::XChaCha20Poly1305 => 32,
        }
    }

    /// IV/nonce length; 0 when the cipher takes none (ECB).
    pub fn iv_len(self) -> usize {
        match self {
            CipherSpec::Aes { mode, .. } => match mode {
                AesMode::Gcm => 12,
                AesMode::Cbc | AesMode::Ctr => AES_BLOCK,
                AesMode::Ecb => 0,
            },
            CipherSpec::ChaCha20Poly1305 => 12,
            CipherSpec::XChaCha20Poly1305 => 24,
        }
    }

    pub fn is_aead(self) -> bool {
        matches!(
            self,
            CipherSpec::Aes { mode: AesMode::Gcm, .. }
                | CipherSpec::ChaCha20Poly1305
                | CipherSpec::XChaCha20Poly1305
        )
    }

    /// AEAD output is `ciphertext | tag(16)`.
    pub fn encrypt(self, key: &[u8], iv: &[u8], aad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>> {
        self.validate(key, iv, aad)?;
        match self {
            CipherSpec::Aes { key_size, mode } => with_aes!(key_size, |C| match mode {
                AesMode::Gcm => aead_encrypt(&AesGcm::<C, U12>::new_from_slice(key).map_err(internal)?, iv, aad, plaintext),
                AesMode::Cbc => Ok(cbc::Encryptor::<C>::new_from_slices(key, iv)
                    .map_err(internal)?
                    .encrypt_padded_vec_mut::<Pkcs7>(plaintext)),
                AesMode::Ctr => {
                    let mut buf = plaintext.to_vec();
                    ctr::Ctr128BE::<C>::new_from_slices(key, iv)
                        .map_err(internal)?
                        .apply_keystream(&mut buf);
                    Ok(buf)
                }
                AesMode::Ecb => Ok(ecb::Encryptor::<C>::new_from_slice(key)
                    .map_err(internal)?
                    .encrypt_padded_vec_mut::<Pkcs7>(plaintext)),
            }),
            CipherSpec::ChaCha20Poly1305 => {
                aead_encrypt(&ChaCha20Poly1305::new_from_slice(key).map_err(internal)?, iv, aad, plaintext)
            }
            CipherSpec::XChaCha20Poly1305 => {
                aead_encrypt(&XChaCha20Poly1305::new_from_slice(key).map_err(internal)?, iv, aad, plaintext)
            }
        }
    }

    pub fn decrypt(self, key: &[u8], iv: &[u8], aad: &[u8], ciphertext: &[u8]) -> Result<Vec<u8>> {
        self.validate(key, iv, aad)?;
        match self {
            CipherSpec::Aes { key_size, mode } => {
                if matches!(mode, AesMode::Cbc | AesMode::Ecb) {
                    check_block_aligned(ciphertext)?;
                }
                with_aes!(key_size, |C| match mode {
                    AesMode::Gcm => aead_decrypt(&AesGcm::<C, U12>::new_from_slice(key).map_err(internal)?, iv, aad, ciphertext),
                    AesMode::Cbc => cbc::Decryptor::<C>::new_from_slices(key, iv)
                        .map_err(internal)?
                        .decrypt_padded_vec_mut::<Pkcs7>(ciphertext)
                        .map_err(|_| CryptoError::BadPadding),
                    // CTR is symmetric.
                    AesMode::Ctr => self.encrypt(key, iv, aad, ciphertext),
                    AesMode::Ecb => ecb::Decryptor::<C>::new_from_slice(key)
                        .map_err(internal)?
                        .decrypt_padded_vec_mut::<Pkcs7>(ciphertext)
                        .map_err(|_| CryptoError::BadPadding),
                })
            }
            CipherSpec::ChaCha20Poly1305 => {
                aead_decrypt(&ChaCha20Poly1305::new_from_slice(key).map_err(internal)?, iv, aad, ciphertext)
            }
            CipherSpec::XChaCha20Poly1305 => {
                aead_decrypt(&XChaCha20Poly1305::new_from_slice(key).map_err(internal)?, iv, aad, ciphertext)
            }
        }
    }

    fn validate(self, key: &[u8], iv: &[u8], aad: &[u8]) -> Result<()> {
        if key.len() != self.key_len() {
            return Err(CryptoError::InvalidKeyLength { expected: self.key_len(), actual: key.len() });
        }
        if iv.len() != self.iv_len() {
            return Err(CryptoError::InvalidIvLength { expected: self.iv_len(), actual: iv.len() });
        }
        if !aad.is_empty() && !self.is_aead() {
            return Err(CryptoError::InvalidParams("AAD is only supported by AEAD ciphers".into()));
        }
        Ok(())
    }
}

fn aead_encrypt<A: Aead>(cipher: &A, nonce: &[u8], aad: &[u8], msg: &[u8]) -> Result<Vec<u8>> {
    cipher
        .encrypt(GenericArray::from_slice(nonce), Payload { msg, aad })
        .map_err(|_| CryptoError::Internal("AEAD encryption failed".into()))
}

fn aead_decrypt<A: Aead>(cipher: &A, nonce: &[u8], aad: &[u8], msg: &[u8]) -> Result<Vec<u8>> {
    cipher
        .decrypt(GenericArray::from_slice(nonce), Payload { msg, aad })
        .map_err(|_| CryptoError::AuthenticationFailed)
}

fn check_block_aligned(data: &[u8]) -> Result<()> {
    if data.is_empty() || !data.len().is_multiple_of(AES_BLOCK) {
        return Err(CryptoError::InvalidData(format!(
            "ciphertext must be a non-empty multiple of {AES_BLOCK} bytes, got {}",
            data.len()
        )));
    }
    Ok(())
}

/// Lengths are validated up front, so construction errors indicate a bug.
fn internal(e: impl std::fmt::Display) -> CryptoError {
    CryptoError::Internal(e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Vectors from NIST SP 800-38A and Node.js `crypto` (see each test).
    const K128: &str = "2b7e151628aed2a6abf7158809cf4f3c";
    const K192: &str = "8e73b0f7da0e6452c810f32b809079e562f8ead2522c6b7b";
    const K256: &str = "603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4";
    const IV16: &str = "000102030405060708090a0b0c0d0e0f";
    const NONCE12: &str = "cafebabefacedbaddecaf888";
    const BLOCK: &str = "6bc1bee22e409f96e93d7e117393172a";

    fn h(s: &str) -> Vec<u8> {
        hex::decode(s).unwrap()
    }

    fn aes(bits: u16, mode: AesMode) -> CipherSpec {
        CipherSpec::Aes { key_size: AesKeySize::try_from(bits).unwrap(), mode }
    }

    fn all_ciphers() -> Vec<CipherSpec> {
        let mut v = vec![CipherSpec::ChaCha20Poly1305, CipherSpec::XChaCha20Poly1305];
        for bits in [128, 192, 256] {
            for mode in [AesMode::Gcm, AesMode::Cbc, AesMode::Ctr, AesMode::Ecb] {
                v.push(aes(bits, mode));
            }
        }
        v
    }

    #[test]
    fn aes_128_ecb_matches_nist() {
        let ct = aes(128, AesMode::Ecb).encrypt(&h(K128), &[], &[], &h(BLOCK)).unwrap();
        // First block from SP 800-38A F.1.1; second block is PKCS7 padding (Node).
        assert_eq!(hex::encode(ct), "3ad77bb40d7a3660a89ecaf32466ef97a254be88e037ddd9d79fb6411c3f9df8");
    }

    #[test]
    fn aes_128_ctr_matches_nist() {
        let ct = aes(128, AesMode::Ctr)
            .encrypt(&h(K128), &h("f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff"), &[], &h(BLOCK))
            .unwrap();
        assert_eq!(hex::encode(ct), "874d6191b620e3261bef6864990db6ce");
    }

    #[test]
    fn aes_256_cbc_first_block_matches_nist() {
        let ct = aes(256, AesMode::Cbc).encrypt(&h(K256), &h(IV16), &[], &h(BLOCK)).unwrap();
        assert_eq!(hex::encode(&ct[..16]), "f58c4c04d6e5f1ba779eabfb5f7bfbd6");
    }

    #[test]
    fn aes_192_cbc_matches_node() {
        let ct = aes(192, AesMode::Cbc).encrypt(&h(K192), &h(IV16), &[], b"hello world").unwrap();
        assert_eq!(hex::encode(&ct), "d403597f13c92a341e7f8582f714448a");
        let pt = aes(192, AesMode::Cbc).decrypt(&h(K192), &h(IV16), &[], &ct).unwrap();
        assert_eq!(pt, b"hello world");
    }

    #[test]
    fn aes_256_gcm_with_aad_matches_node() {
        // Node: iv | ciphertext | tag, base64.
        let blob = crate::common::encoding::decode(
            "yv66vvrO263eyviIz0KEHIBmphTk8h616pnmjYzuX9q/cydTtJTO",
            crate::common::encoding::Encoding::Base64,
        )
        .unwrap();
        let (iv, ct) = blob.split_at(12);
        let pt = aes(256, AesMode::Gcm).decrypt(&h(K256), iv, b"hdr", ct).unwrap();
        assert_eq!(pt, b"hello world");
    }

    #[test]
    fn chacha20_poly1305_matches_node() {
        let ct = CipherSpec::ChaCha20Poly1305
            .encrypt(&h(K256), &h(NONCE12), &[], b"hello world")
            .unwrap();
        assert_eq!(hex::encode(ct), "c0d36cf2687e687cb69f3ae300628cacf0a3bd0ae9a15cc4f5eabd");
    }

    #[test]
    fn every_cipher_round_trips() {
        for cipher in all_ciphers() {
            let key = vec![7u8; cipher.key_len()];
            let iv = vec![9u8; cipher.iv_len()];
            let aad: &[u8] = if cipher.is_aead() { b"meta" } else { b"" };
            let msg = b"The quick brown fox jumps over the lazy dog";
            let ct = cipher.encrypt(&key, &iv, aad, msg).unwrap();
            assert_ne!(&ct[..], &msg[..], "{cipher:?}");
            assert_eq!(cipher.decrypt(&key, &iv, aad, &ct).unwrap(), msg, "{cipher:?}");
        }
    }

    #[test]
    fn aead_detects_tampering_and_wrong_aad() {
        for cipher in all_ciphers().into_iter().filter(|c| c.is_aead()) {
            let key = vec![1u8; cipher.key_len()];
            let iv = vec![2u8; cipher.iv_len()];
            let mut ct = cipher.encrypt(&key, &iv, b"a", b"payload").unwrap();

            assert!(matches!(cipher.decrypt(&key, &iv, b"b", &ct), Err(CryptoError::AuthenticationFailed)));
            ct[0] ^= 1;
            assert!(matches!(cipher.decrypt(&key, &iv, b"a", &ct), Err(CryptoError::AuthenticationFailed)));
        }
    }

    #[test]
    fn cbc_with_wrong_key_reports_bad_padding_or_garbage() {
        let cipher = aes(128, AesMode::Cbc);
        let ct = cipher.encrypt(&h(K128), &h(IV16), &[], b"secret").unwrap();
        let wrong = vec![0u8; 16];
        match cipher.decrypt(&wrong, &h(IV16), &[], &ct) {
            Err(CryptoError::BadPadding) => {}
            Ok(pt) => assert_ne!(pt, b"secret"), // padding can be valid by chance
            Err(e) => panic!("unexpected error: {e}"),
        }
    }

    #[test]
    fn rejects_wrong_lengths() {
        let cipher = aes(256, AesMode::Gcm);
        assert!(matches!(
            cipher.encrypt(&[0; 16], &[0; 12], &[], b"x"),
            Err(CryptoError::InvalidKeyLength { expected: 32, actual: 16 })
        ));
        assert!(matches!(
            cipher.encrypt(&[0; 32], &[0; 16], &[], b"x"),
            Err(CryptoError::InvalidIvLength { expected: 12, actual: 16 })
        ));
    }

    #[test]
    fn rejects_unaligned_block_ciphertext() {
        let res = aes(128, AesMode::Cbc).decrypt(&[0; 16], &[0; 16], &[], &[0; 15]);
        assert!(matches!(res, Err(CryptoError::InvalidData(_))));
    }

    #[test]
    fn rejects_aad_for_non_aead() {
        let res = aes(128, AesMode::Cbc).encrypt(&[0; 16], &[0; 16], b"aad", b"x");
        assert!(matches!(res, Err(CryptoError::InvalidParams(_))));
    }
}
