//! Signs edited header and payload JSON into a new token. The JSON is
//! minified with the lossless formatter, so key order, duplicate keys and big
//! numbers end up in the token exactly as written.

use std::str::FromStr;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use jsonwebtoken::{Algorithm, AlgorithmFamily, EncodingKey};
use serde_json::{Map, Value};

use crate::modules::json;

use super::error::JwtError;
use super::service::{describe, secret_bytes};
use super::types::{KeyInput, SignRequest, SignResponse};

pub fn sign(req: &SignRequest) -> Result<SignResponse, JwtError> {
    let header = json::minify(&req.header).map_err(|e| JwtError::sign(format!("header: {e}")))?;
    let fields: Map<String, Value> =
        serde_json::from_str(&header).map_err(|_| JwtError::sign("the header must be a JSON object"))?;
    let alg_name = fields
        .get("alg")
        .and_then(Value::as_str)
        .ok_or_else(|| JwtError::sign("the header needs an \"alg\", e.g. \"HS256\""))?;
    let payload = json::minify(&req.payload).map_err(|e| JwtError::sign(format!("payload: {e}")))?;
    let message = format!("{}.{}", URL_SAFE_NO_PAD.encode(&header), URL_SAFE_NO_PAD.encode(&payload));

    if alg_name.eq_ignore_ascii_case("none") {
        return Ok(SignResponse { token: format!("{message}.") });
    }
    let alg = Algorithm::from_str(alg_name)
        .map_err(|_| JwtError::sign(format!("unsupported algorithm \"{alg_name}\"")))?;
    let hmac = alg.family() == AlgorithmFamily::Hmac;
    let key = req.key.as_ref().filter(|k| !k.value.trim().is_empty()).ok_or_else(|| {
        JwtError::sign(format!("{alg:?} needs {} to sign", if hmac { "the shared secret" } else { "a private key" }))
    })?;

    let signature = jsonwebtoken::crypto::sign(message.as_bytes(), &signing_key(key, alg)?, alg)
        .map_err(|e| JwtError::sign(describe(e.kind(), alg)))?;
    Ok(SignResponse { token: format!("{message}.{signature}") })
}

/// An HMAC secret, or a PKCS#8 / PKCS#1 private key in PEM.
fn signing_key(key: &KeyInput, alg: Algorithm) -> Result<EncodingKey, JwtError> {
    let text = key.value.trim();
    let family = alg.family();

    if text.starts_with("-----BEGIN") {
        if family == AlgorithmFamily::Hmac {
            return Err(JwtError::sign(format!("{alg:?} is signed with a shared secret, not a PEM key")));
        }
        if text.contains("PUBLIC KEY-----") || text.contains("CERTIFICATE-----") {
            return Err(JwtError::sign("signing needs the private key; a public key or certificate can only verify"));
        }
        if text.contains("BEGIN EC PRIVATE KEY") {
            return Err(JwtError::sign(
                "convert this EC key to PKCS#8 first: openssl pkcs8 -topk8 -nocrypt -in key.pem",
            ));
        }
        let pem = text.as_bytes();
        let loaded = match family {
            AlgorithmFamily::Rsa => EncodingKey::from_rsa_pem(pem),
            AlgorithmFamily::Ec => EncodingKey::from_ec_pem(pem),
            AlgorithmFamily::Ed => EncodingKey::from_ed_pem(pem),
            AlgorithmFamily::Hmac => unreachable!("handled above"),
        };
        return loaded.map_err(|e| JwtError::sign(format!("cannot read the private key: {}", describe(e.kind(), alg))));
    }

    if family != AlgorithmFamily::Hmac {
        return Err(JwtError::sign(format!("{alg:?} needs a private key in PEM (-----BEGIN PRIVATE KEY-----)")));
    }
    let secret = secret_bytes(key).map_err(JwtError::sign)?;
    EncodingKey::from_secret(&secret).map_err(|e| JwtError::sign(describe(e.kind(), alg)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::encoding::Encoding;
    use crate::modules::jwt::service::run;
    use crate::modules::jwt::types::{JwtRequest, SignatureStatus};

    const RSA_PRIVATE: &str = include_str!("testdata/rsa.pem");
    const RSA_PUBLIC: &str = include_str!("testdata/rsa.pub.pem");
    const EC_PRIVATE: &str = include_str!("testdata/ec.pem");
    const EC_PUBLIC: &str = include_str!("testdata/ec.pub.pem");
    const ED_PRIVATE: &str = include_str!("testdata/ed.pem");
    const ED_PUBLIC: &str = include_str!("testdata/ed.pub.pem");

    fn key(value: &str) -> Option<KeyInput> {
        Some(KeyInput { value: value.into(), secret_encoding: Encoding::Utf8 })
    }

    fn sign_with(alg: &str, payload: &str, signing_key: Option<KeyInput>) -> Result<String, JwtError> {
        let header = format!("{{\n  \"alg\": \"{alg}\",\n  \"typ\": \"JWT\"\n}}");
        sign(&SignRequest { header, payload: payload.into(), key: signing_key }).map(|r| r.token)
    }

    fn verify(token: &str, verifying_key: &str) -> SignatureStatus {
        run(&JwtRequest { token: token.into(), key: key(verifying_key) }).unwrap().signature.status
    }

    fn sign_error(alg: &str, payload: &str, signing_key: Option<KeyInput>) -> String {
        sign_with(alg, payload, signing_key).unwrap_err().message
    }

    #[test]
    fn signed_tokens_verify_for_every_family() {
        let cases = [
            ("HS256", "secret", "secret"),
            ("HS512", "secret", "secret"),
            ("RS256", RSA_PRIVATE, RSA_PUBLIC),
            ("PS384", RSA_PRIVATE, RSA_PUBLIC),
            ("ES256", EC_PRIVATE, EC_PUBLIC),
            ("EdDSA", ED_PRIVATE, ED_PUBLIC),
        ];
        for (alg, private, public) in cases {
            let token = sign_with(alg, r#"{"sub":"42"}"#, key(private)).unwrap();
            assert_eq!(verify(&token, public), SignatureStatus::Valid, "{alg}");
        }
    }

    #[test]
    fn keeps_the_edited_json_exactly_but_minified() {
        let payload = "{\n  \"z\": 1,\n  \"a\": 12345678901234567890,\n  \"a\": \"dup\"\n}";
        let token = sign_with("HS256", payload, key("k")).unwrap();
        let parts: Vec<&str> = token.split('.').collect();
        let decode = |s: &str| String::from_utf8(URL_SAFE_NO_PAD.decode(s).unwrap()).unwrap();
        assert_eq!(decode(parts[0]), r#"{"alg":"HS256","typ":"JWT"}"#);
        assert_eq!(decode(parts[1]), r#"{"z":1,"a":12345678901234567890,"a":"dup"}"#);
    }

    #[test]
    fn makes_unsigned_tokens_for_alg_none() {
        let token = sign_with("none", "{}", None).unwrap();
        assert!(token.ends_with('.'));
        assert_eq!(run(&JwtRequest { token, key: None }).unwrap().signature.status, SignatureStatus::Unsigned);
    }

    #[test]
    fn explains_bad_header_and_payload() {
        let bad_header = |header: &str| {
            sign(&SignRequest { header: header.into(), payload: "{}".into(), key: key("k") }).unwrap_err().message
        };
        assert!(bad_header("[1]").contains("must be a JSON object"));
        assert!(bad_header(r#"{"typ":"JWT"}"#).contains("needs an \"alg\""));
        assert!(bad_header("{").starts_with("header: "));
        assert!(sign_error("HS256", "{\n  \"a\": }", key("k")).starts_with("payload: line 2"));
        assert!(sign_error("XY1", "{}", key("k")).contains("unsupported algorithm \"XY1\""));
    }

    #[test]
    fn explains_missing_and_wrong_keys() {
        assert!(sign_error("HS256", "{}", None).contains("needs the shared secret"));
        assert!(sign_error("RS256", "{}", key("  ")).contains("needs a private key"));
        assert!(sign_error("RS256", "{}", key(RSA_PUBLIC)).contains("a public key or certificate can only verify"));
        assert!(sign_error("HS256", "{}", key(RSA_PRIVATE)).contains("shared secret, not a PEM key"));
        assert!(sign_error("RS256", "{}", key("secret")).contains("needs a private key in PEM"));
        let sec1 = "-----BEGIN EC PRIVATE KEY-----\nMHcCAQEE\n-----END EC PRIVATE KEY-----";
        assert!(sign_error("ES256", "{}", key(sec1)).contains("openssl pkcs8 -topk8"));
        // Valid PEM, wrong family.
        assert_eq!(sign_error("ES256", "{}", key(ED_PRIVATE)), "cannot read the private key: the key does not fit ES256");
    }
}
