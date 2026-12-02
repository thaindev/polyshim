use hmac::{Hmac, Mac};
use md5::Md5;
use sha1::Sha1;
use sha2::{Digest, Sha256, Sha384, Sha512};
use sha3::{Sha3_256, Sha3_512};

use crate::common::encoding::{self, Encoding};

use super::error::HashError;
use super::types::{Digest as DigestHex, HashRequest, HashResponse};

pub fn run(req: &HashRequest) -> Result<HashResponse, HashError> {
    let decoded;
    let data: &[u8] = match req.input_encoding {
        None => &req.input,
        Some(enc) => {
            let text = std::str::from_utf8(&req.input).map_err(|_| HashError::Request("input is not UTF-8 text".into()))?;
            decoded = encoding::decode(text, enc).map_err(HashError::Input)?;
            &decoded
        }
    };
    let mut hashers = Hashers::new(req.key.as_ref())?;
    hashers.update(data);
    Ok(hashers.finish())
}

pub fn decode_key(text: &str, enc: Encoding) -> Result<Vec<u8>, HashError> {
    let raw = if enc == Encoding::Utf8 { text } else { text.trim() };
    encoding::decode(raw, enc).map_err(HashError::Key)
}

/// One running digest (or HMAC), fed data piece by piece.
trait Hasher: Send {
    fn update(&mut self, data: &[u8]);
    fn finish(self: Box<Self>) -> Vec<u8>;
}

struct Plain<D>(D);
impl<D: Digest + Send> Hasher for Plain<D> {
    fn update(&mut self, data: &[u8]) {
        Digest::update(&mut self.0, data);
    }
    fn finish(self: Box<Self>) -> Vec<u8> {
        self.0.finalize().to_vec()
    }
}

struct Keyed<M>(M);
impl<M: Mac + Send> Hasher for Keyed<M> {
    fn update(&mut self, data: &[u8]) {
        Mac::update(&mut self.0, data);
    }
    fn finish(self: Box<Self>) -> Vec<u8> {
        self.0.finalize().into_bytes().to_vec()
    }
}

/// Above this, a piece of data is hashed by every algorithm at once (one thread each).
const PARALLEL_FROM: usize = 1 << 20;

/// Every algorithm the tool shows, fed the same data: all at once for text, piece by piece for files.
pub struct Hashers {
    hashers: Vec<(&'static str, Box<dyn Hasher>)>,
    bytes: usize,
    hmac: bool,
}

impl Hashers {
    pub fn new(key: Option<&(String, Encoding)>) -> Result<Self, HashError> {
        let key = key.map(|(text, enc)| decode_key(text, *enc)).transpose()?;
        macro_rules! hasher {
            ($name:literal, $alg:ty) => {
                (
                    $name,
                    match &key {
                        Some(k) => Box::new(Keyed(<Hmac<$alg>>::new_from_slice(k).expect("HMAC takes any key length")))
                            as Box<dyn Hasher>,
                        None => Box::new(Plain(<$alg>::new())),
                    },
                )
            };
        }
        let hashers = vec![
            hasher!("MD5", Md5),
            hasher!("SHA-1", Sha1),
            hasher!("SHA-256", Sha256),
            hasher!("SHA-384", Sha384),
            hasher!("SHA-512", Sha512),
            hasher!("SHA3-256", Sha3_256),
            hasher!("SHA3-512", Sha3_512),
        ];
        Ok(Hashers { hashers, bytes: 0, hmac: key.is_some() })
    }

    pub fn update(&mut self, data: &[u8]) {
        self.bytes += data.len();
        if data.len() < PARALLEL_FROM {
            self.hashers.iter_mut().for_each(|(_, h)| h.update(data));
        } else {
            std::thread::scope(|s| {
                for (_, h) in &mut self.hashers {
                    s.spawn(move || h.update(data));
                }
            });
        }
    }

    pub fn finish(self) -> HashResponse {
        let digests = self.hashers.into_iter().map(|(algorithm, h)| DigestHex { algorithm, hex: hex::encode(h.finish()) }).collect();
        HashResponse { bytes: self.bytes, hmac: self.hmac, digests }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hash(input: &[u8], input_encoding: Option<Encoding>, key: Option<(&str, Encoding)>) -> HashResponse {
        let key = key.map(|(k, e)| (k.to_owned(), e));
        run(&HashRequest { input: input.to_vec(), input_encoding, key }).unwrap()
    }

    fn hex_of(res: &HashResponse, alg: &str) -> String {
        res.digests.iter().find(|d| d.algorithm == alg).unwrap().hex.clone()
    }

    #[test]
    fn matches_known_digests_of_abc() {
        // Test vectors from RFC 1321, FIPS 180-4 and FIPS 202.
        let res = hash(b"abc", Some(Encoding::Utf8), None);
        assert_eq!(res.bytes, 3);
        assert!(!res.hmac);
        assert_eq!(hex_of(&res, "MD5"), "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(hex_of(&res, "SHA-1"), "a9993e364706816aba3e25717850c26c9cd0d89d");
        assert_eq!(hex_of(&res, "SHA-256"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_eq!(
            hex_of(&res, "SHA3-256"),
            "3a985da74fe225b2045c172d6bd390bd855f086e3e9d525b46bfe24511431532"
        );
        assert_eq!(res.digests.len(), 7);
    }

    #[test]
    fn decodes_text_input_and_hashes_raw_bytes_as_is() {
        let from_hex = hash(b"616263", Some(Encoding::Hex), None);
        let from_b64 = hash(b"YWJj", Some(Encoding::Base64), None);
        let raw = hash(b"abc", None, None);
        assert_eq!(from_hex, raw);
        assert_eq!(from_b64, raw);
    }

    #[test]
    fn computes_hmacs_with_a_key() {
        // RFC 4231 test case 2.
        let res = hash(b"what do ya want for nothing?", Some(Encoding::Utf8), Some(("Jefe", Encoding::Utf8)));
        assert!(res.hmac);
        assert_eq!(
            hex_of(&res, "SHA-256"),
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
        let hex_key = hash(b"what do ya want for nothing?", Some(Encoding::Utf8), Some(("4a656665", Encoding::Hex)));
        assert_eq!(hex_of(&hex_key, "SHA-256"), hex_of(&res, "SHA-256"));
    }

    #[test]
    fn hashing_in_pieces_gives_the_same_digests() {
        let data: Vec<u8> = (0..3 * PARALLEL_FROM).map(|i| (i % 251) as u8).collect();
        let key = Some(("k".to_string(), Encoding::Utf8));
        for key in [None, key.as_ref()] {
            let mut whole = Hashers::new(key).unwrap();
            whole.update(&data);
            let mut pieces = Hashers::new(key).unwrap();
            for piece in data.chunks(PARALLEL_FROM + 7) {
                pieces.update(piece);
            }
            assert_eq!(pieces.finish(), whole.finish());
        }
    }

    #[test]
    fn reports_bad_input_and_key_encodings() {
        let err = |input: &[u8], enc, key: Option<(&str, Encoding)>| {
            run(&HashRequest { input: input.to_vec(), input_encoding: enc, key: key.map(|(k, e)| (k.into(), e)) })
                .unwrap_err()
        };
        assert!(matches!(err(b"zz", Some(Encoding::Hex), None), HashError::Input(_)));
        assert!(matches!(err(b"abc", Some(Encoding::Utf8), Some(("zz", Encoding::Hex))), HashError::Key(_)));
        assert!(matches!(err(&[0xff], Some(Encoding::Utf8), None), HashError::Request(_)));
    }
}
