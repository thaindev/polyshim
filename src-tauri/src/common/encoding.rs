//! Text <-> bytes conversion used by tool inputs and outputs.

use std::fmt;

use base64::alphabet;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::engine::{DecodePaddingMode, GeneralPurpose, GeneralPurposeConfig};
use base64::Engine;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Encoding {
    Utf8,
    Hex,
    Base64,
    Base64url,
}

impl fmt::Display for Encoding {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            Encoding::Utf8 => "UTF-8",
            Encoding::Hex => "hex",
            Encoding::Base64 => "base64",
            Encoding::Base64url => "base64url",
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum EncodingError {
    #[error("invalid {encoding}: {reason}")]
    InvalidInput { encoding: Encoding, reason: String },
    #[error("result is not valid UTF-8 text, choose hex or base64 output")]
    NotUtf8,
}

/// Decoders accept input with or without `=` padding.
const LENIENT: GeneralPurposeConfig =
    GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent);
const BASE64_LENIENT: GeneralPurpose = GeneralPurpose::new(&alphabet::STANDARD, LENIENT);
const BASE64URL_LENIENT: GeneralPurpose = GeneralPurpose::new(&alphabet::URL_SAFE, LENIENT);

/// Decodes `text` into bytes. Whitespace is ignored for hex/base64 so pasted,
/// line-wrapped values work.
pub fn decode(text: &str, encoding: Encoding) -> Result<Vec<u8>, EncodingError> {
    let invalid = |reason: String| EncodingError::InvalidInput { encoding, reason };
    match encoding {
        Encoding::Utf8 => Ok(text.as_bytes().to_vec()),
        Encoding::Hex => hex::decode(strip_whitespace(text)).map_err(|e| invalid(e.to_string())),
        Encoding::Base64 => BASE64_LENIENT
            .decode(strip_whitespace(text))
            .map_err(|e| invalid(e.to_string())),
        Encoding::Base64url => BASE64URL_LENIENT
            .decode(strip_whitespace(text))
            .map_err(|e| invalid(e.to_string())),
    }
}

pub fn encode(bytes: &[u8], encoding: Encoding) -> Result<String, EncodingError> {
    Ok(match encoding {
        Encoding::Utf8 => String::from_utf8(bytes.to_vec()).map_err(|_| EncodingError::NotUtf8)?,
        Encoding::Hex => hex::encode(bytes),
        Encoding::Base64 => STANDARD.encode(bytes),
        Encoding::Base64url => URL_SAFE_NO_PAD.encode(bytes),
    })
}

fn strip_whitespace(text: &str) -> String {
    text.chars().filter(|c| !c.is_whitespace()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    const BYTES: &[u8] = &[0xfb, 0xff, 0x00, 0x41];

    #[test]
    fn round_trips_every_binary_encoding() {
        for enc in [Encoding::Hex, Encoding::Base64, Encoding::Base64url] {
            let text = encode(BYTES, enc).unwrap();
            assert_eq!(decode(&text, enc).unwrap(), BYTES, "{enc}");
        }
    }

    #[test]
    fn encodes_known_values() {
        assert_eq!(encode(BYTES, Encoding::Hex).unwrap(), "fbff0041");
        assert_eq!(encode(BYTES, Encoding::Base64).unwrap(), "+/8AQQ==");
        assert_eq!(encode(BYTES, Encoding::Base64url).unwrap(), "-_8AQQ");
    }

    #[test]
    fn decoding_ignores_whitespace_and_padding() {
        assert_eq!(decode("FB FF\n00 41", Encoding::Hex).unwrap(), BYTES);
        assert_eq!(decode("+/8A\nQQ", Encoding::Base64).unwrap(), BYTES);
        assert_eq!(decode("-_8AQQ==", Encoding::Base64url).unwrap(), BYTES);
    }

    #[test]
    fn utf8_is_passed_through() {
        assert_eq!(decode("xin chào", Encoding::Utf8).unwrap(), "xin chào".as_bytes());
        assert_eq!(encode("xin chào".as_bytes(), Encoding::Utf8).unwrap(), "xin chào");
    }

    #[test]
    fn rejects_invalid_input() {
        assert!(matches!(
            decode("abc", Encoding::Hex),
            Err(EncodingError::InvalidInput { encoding: Encoding::Hex, .. })
        ));
        assert!(decode("@@@", Encoding::Base64).is_err());
    }

    #[test]
    fn rejects_non_utf8_output() {
        assert_eq!(encode(BYTES, Encoding::Utf8), Err(EncodingError::NotUtf8));
    }
}
