//! Request/response contract with the frontend.
//! Mirrored in `src/modules/jwt/model/types.ts`; keep both in sync.

use serde::{Deserialize, Serialize};

use crate::common::encoding::Encoding;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JwtRequest {
    pub token: String,
    /// Omitted (or blank) to only decode.
    pub key: Option<KeyInput>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyInput {
    /// HMAC secret, or a public key as PEM / certificate / JWK / JWKS (detected from the text).
    pub value: String,
    /// How an HMAC secret is written; ignored for public keys.
    pub secret_encoding: Encoding,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JwtResponse {
    /// Pretty-printed, key order and number text kept.
    pub header: String,
    /// Pretty-printed JSON, or the decoded text as-is when it is not JSON.
    pub payload: String,
    pub payload_is_json: bool,
    /// `alg` from the header, if it is a string.
    pub alg: Option<String>,
    pub signature: Signature,
}

/// Builds a new token from edited JSON (`jwt_sign`).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SignRequest {
    /// JSON object text with an `alg`; minified (order and numbers kept) before encoding.
    pub header: String,
    /// JSON text; minified the same way.
    pub payload: String,
    /// HMAC secret or PEM private key; not needed for `alg: none`.
    pub key: Option<KeyInput>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignResponse {
    pub token: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SignatureStatus {
    /// No key given.
    NotChecked,
    Valid,
    Invalid,
    /// `alg: none`.
    Unsigned,
    /// The key could not be used (bad format, wrong type for `alg`, kid not found, …).
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Signature {
    pub status: SignatureStatus,
    pub message: Option<String>,
}

impl Signature {
    pub fn new(status: SignatureStatus, message: Option<String>) -> Self {
        Signature { status, message }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_frontend_request() {
        let req: JwtRequest = serde_json::from_value(serde_json::json!({
            "token": "a.b.c",
            "key": { "value": "s3cret", "secretEncoding": "base64url" }
        }))
        .unwrap();
        let key = req.key.unwrap();
        assert_eq!((key.value.as_str(), key.secret_encoding), ("s3cret", Encoding::Base64url));

        let req: JwtRequest = serde_json::from_value(serde_json::json!({ "token": "a.b.c", "key": null })).unwrap();
        assert!(req.key.is_none());
    }

    #[test]
    fn serializes_response_in_camel_case() {
        let res = JwtResponse {
            header: "{}".into(),
            payload: "{}".into(),
            payload_is_json: true,
            alg: Some("HS256".into()),
            signature: Signature::new(SignatureStatus::NotChecked, None),
        };
        assert_eq!(
            serde_json::to_value(res).unwrap(),
            serde_json::json!({
                "header": "{}", "payload": "{}", "payloadIsJson": true, "alg": "HS256",
                "signature": { "status": "notChecked", "message": null }
            })
        );
    }
}
