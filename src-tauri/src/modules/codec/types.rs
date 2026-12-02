//! Request/response contract with the frontend.
//! Mirrored in `src/modules/codec/model/types.ts`; keep both in sync.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Encode,
    Decode,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HexSeparator {
    None,
    Space,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UrlMode {
    /// Like JS `encodeURIComponent`.
    Component,
    /// `application/x-www-form-urlencoded`: space becomes `+`.
    Form,
    /// Like JS `encodeURI`: keeps URL structure characters.
    Full,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum HtmlMode {
    /// Only `& < > " '`.
    Special,
    /// Also every non-ASCII character, as numeric entities.
    NonAscii,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum FormatSpec {
    #[serde(rename_all = "camelCase")]
    Base64 { url_safe: bool, padding: bool },
    Hex { uppercase: bool, separator: HexSeparator },
    Url { mode: UrlMode },
    Html { mode: HtmlMode },
    JsonString,
    Base32 { padding: bool },
    Binary,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodecRequest {
    pub direction: Direction,
    pub format: FormatSpec,
    pub input: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodecResponse {
    /// The text; for decoded bytes that aren't UTF-8 text, their hex dump.
    pub output: String,
    /// Set when the decoded bytes aren't text (an image, a PDF, compressed data …).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub binary: Option<BinaryInfo>,
}

/// What decoded bytes are, when they aren't text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BinaryInfo {
    pub size: usize,
    /// From the bytes' signature, else from a data: URI.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    /// e.g. "PNG image".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    /// The bytes as standard Base64, for an image preview (images only, up to a size).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base64: Option<String>,
    /// The hex dump covers only the start of the bytes.
    pub truncated: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_frontend_request() {
        let req: CodecRequest = serde_json::from_value(serde_json::json!({
            "direction": "decode",
            "format": { "type": "base64", "urlSafe": true, "padding": false },
            "input": "abc"
        }))
        .unwrap();
        assert_eq!(req.direction, Direction::Decode);
        assert_eq!(req.format, FormatSpec::Base64 { url_safe: true, padding: false });
    }

    #[test]
    fn deserializes_every_format() {
        let cases = [
            (serde_json::json!({ "type": "hex", "uppercase": true, "separator": "space" }),
             FormatSpec::Hex { uppercase: true, separator: HexSeparator::Space }),
            (serde_json::json!({ "type": "url", "mode": "form" }), FormatSpec::Url { mode: UrlMode::Form }),
            (serde_json::json!({ "type": "html", "mode": "nonAscii" }), FormatSpec::Html { mode: HtmlMode::NonAscii }),
            (serde_json::json!({ "type": "jsonString" }), FormatSpec::JsonString),
            (serde_json::json!({ "type": "base32", "padding": true }), FormatSpec::Base32 { padding: true }),
            (serde_json::json!({ "type": "binary" }), FormatSpec::Binary),
        ];
        for (json, expected) in cases {
            assert_eq!(serde_json::from_value::<FormatSpec>(json).unwrap(), expected);
        }
    }
}
