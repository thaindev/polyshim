//! Request/response contract with the frontend (`src/modules/hash/api.ts`; keep in sync).
//!
//! The body is the input itself so it skips JSON encoding; options are headers
//! (files go piece by piece instead, see `hash_file_start` in `mod.rs`):
//! - `x-hash-input-encoding`: `raw` (bytes as-is) or a text encoding
//!   (`utf8`, `hex`, `base64`, `base64url`) the body text is decoded with
//! - `x-hash-key`: optional HMAC key text, base64 of its UTF-8 (headers are ASCII)
//! - `x-hash-key-encoding`: how that key text is written (`utf8`, `hex`, …)

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::Serialize;
use tauri::http::HeaderMap;

use crate::common::encoding::Encoding;

use super::error::HashError;

pub const INPUT_ENCODING_HEADER: &str = "x-hash-input-encoding";
pub const KEY_HEADER: &str = "x-hash-key";
pub const KEY_ENCODING_HEADER: &str = "x-hash-key-encoding";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HashRequest {
    pub input: Vec<u8>,
    /// None: `input` is raw bytes; Some: `input` is UTF-8 text in that encoding.
    pub input_encoding: Option<Encoding>,
    /// HMAC key text and its encoding; None for plain digests.
    pub key: Option<(String, Encoding)>,
}

impl HashRequest {
    pub fn from_ipc(headers: &HeaderMap, body: Vec<u8>) -> Result<Self, HashError> {
        let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
        let input_encoding = match header(INPUT_ENCODING_HEADER) {
            "raw" => None,
            other => Some(parse_encoding(other)?),
        };
        let key = match header(KEY_HEADER) {
            "" => None,
            b64 => {
                let bytes = STANDARD.decode(b64).map_err(|_| HashError::Request("key header is not base64".into()))?;
                let text = String::from_utf8(bytes).map_err(|_| HashError::Request("key is not UTF-8".into()))?;
                Some((text, parse_encoding(header(KEY_ENCODING_HEADER))?))
            }
        };
        Ok(HashRequest { input: body, input_encoding, key })
    }
}

fn parse_encoding(name: &str) -> Result<Encoding, HashError> {
    serde_json::from_value(serde_json::Value::String(name.into()))
        .map_err(|_| HashError::Request(format!("unknown encoding {name:?}")))
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Digest {
    pub algorithm: &'static str,
    /// Lowercase hex; the UI reformats (uppercase, base64).
    pub hex: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HashResponse {
    /// Size of the hashed data, after decoding the input.
    pub bytes: usize,
    pub hmac: bool,
    pub digests: Vec<Digest>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::http::HeaderValue;

    fn headers(pairs: &[(&'static str, &'static str)]) -> HeaderMap {
        let mut h = HeaderMap::new();
        for (k, v) in pairs {
            h.insert(*k, HeaderValue::from_static(v));
        }
        h
    }

    #[test]
    fn parses_raw_and_text_inputs_with_an_optional_key() {
        let raw = HashRequest::from_ipc(&headers(&[(INPUT_ENCODING_HEADER, "raw")]), vec![1, 2]).unwrap();
        assert_eq!((raw.input_encoding, raw.key), (None, None));

        // "c2VjcmV0" is base64 of the key text "secret".
        let h = headers(&[(INPUT_ENCODING_HEADER, "hex"), (KEY_HEADER, "c2VjcmV0"), (KEY_ENCODING_HEADER, "utf8")]);
        let text = HashRequest::from_ipc(&h, b"00ff".to_vec()).unwrap();
        assert_eq!(text.input_encoding, Some(Encoding::Hex));
        assert_eq!(text.key, Some(("secret".into(), Encoding::Utf8)));
    }

    #[test]
    fn rejects_unknown_encodings_and_bad_key_headers() {
        assert!(HashRequest::from_ipc(&headers(&[(INPUT_ENCODING_HEADER, "rot13")]), vec![]).is_err());
        assert!(HashRequest::from_ipc(&HeaderMap::new(), vec![]).is_err());
        let bad_key = headers(&[(INPUT_ENCODING_HEADER, "raw"), (KEY_HEADER, "@@"), (KEY_ENCODING_HEADER, "utf8")]);
        assert!(HashRequest::from_ipc(&bad_key, vec![]).is_err());
    }
}
