//! Decoding is done here (not by `jsonwebtoken`) so the header and payload are
//! shown exactly: key order and big numbers kept, non-JSON payloads shown as
//! text. `jsonwebtoken` only checks the signature; claims such as `exp` are
//! evaluated by the UI against the current time.

use std::str::FromStr;

use jsonwebtoken::errors::ErrorKind;
use jsonwebtoken::jwk::{AlgorithmParameters, Jwk, JwkSet};
use jsonwebtoken::{Algorithm, AlgorithmFamily, DecodingKey};
use serde_json::{Map, Value};

use crate::common::encoding::{self, Encoding};
use crate::modules::json;

use super::error::JwtError;
use super::types::{JwtRequest, JwtResponse, KeyInput, Signature, SignatureStatus};

pub fn run(req: &JwtRequest) -> Result<JwtResponse, JwtError> {
    let token = clean_token(&req.token);
    let parts: Vec<&str> = token.split('.').collect();
    match parts.len() {
        3 => {}
        5 => return Err(JwtError::invalid("this is an encrypted token (JWE); only signed tokens (JWS) can be decoded")),
        n => {
            return Err(JwtError::invalid(format!(
                "expected 3 parts separated by dots (header.payload.signature), found {n}"
            )));
        }
    }

    let header_text = decode_part(parts[0], "header")?;
    let header: Map<String, Value> =
        serde_json::from_str(&header_text).map_err(|_| JwtError::invalid("the header is not a JSON object"))?;
    let alg = header.get("alg").and_then(Value::as_str).map(str::to_owned);
    let kid = header.get("kid").and_then(Value::as_str);

    let payload_text = decode_part(parts[1], "payload")?;
    let (payload, payload_is_json) = match json::beautify(&payload_text) {
        Ok(pretty) => (pretty, true),
        Err(_) => (payload_text, false),
    };

    Ok(JwtResponse {
        header: json::beautify(&header_text).map_err(|e| JwtError::invalid(format!("header: {e}")))?,
        payload,
        payload_is_json,
        signature: verify(&parts, alg.as_deref(), kid, req.key.as_ref()),
        alg,
    })
}

/// Accepts what people actually paste: a whole `Authorization: Bearer …` header
/// line, a quoted string from JSON or code, and tokens wrapped across lines.
fn clean_token(raw: &str) -> String {
    let mut t = raw.trim();
    t = strip_prefix_ignore_case(t, "authorization:").trim_start();
    t = unquote(t).trim();
    t = strip_prefix_ignore_case(t, "bearer ").trim_start();
    t = unquote(t);
    t.chars().filter(|c| !c.is_whitespace()).collect()
}

fn strip_prefix_ignore_case<'a>(s: &'a str, prefix: &str) -> &'a str {
    match s.get(..prefix.len()) {
        Some(head) if head.eq_ignore_ascii_case(prefix) => &s[prefix.len()..],
        _ => s,
    }
}

/// Removes one pair of matching surrounding quotes: "…", '…' or `…`.
fn unquote(s: &str) -> &str {
    for q in ['"', '\'', '`'] {
        if let Some(inner) = s.strip_prefix(q).and_then(|rest| rest.strip_suffix(q)) {
            return inner;
        }
    }
    s
}

fn decode_part(part: &str, name: &str) -> Result<String, JwtError> {
    if part.is_empty() {
        return Err(JwtError::invalid(format!("the {name} is empty")));
    }
    let bytes = encoding::decode(part, Encoding::Base64url)
        .map_err(|_| JwtError::invalid(format!("the {name} is not valid base64url")))?;
    String::from_utf8(bytes).map_err(|_| JwtError::invalid(format!("the {name} is not UTF-8 text")))
}

fn verify(parts: &[&str], alg: Option<&str>, kid: Option<&str>, key: Option<&KeyInput>) -> Signature {
    let error = |message: String| Signature::new(SignatureStatus::Error, Some(message));
    let Some(alg_name) = alg else {
        return error("the header has no \"alg\"".into());
    };
    if alg_name.eq_ignore_ascii_case("none") {
        let message = "alg is \"none\": the token is not signed, so anyone could have made it";
        return Signature::new(SignatureStatus::Unsigned, Some(message.into()));
    }
    let Some(key) = key.filter(|k| !k.value.trim().is_empty()) else {
        return Signature::new(SignatureStatus::NotChecked, None);
    };
    let Ok(algorithm) = Algorithm::from_str(alg_name) else {
        return error(format!("unsupported algorithm \"{alg_name}\""));
    };
    let (decoding_key, key_id) = match load_key(key, algorithm, kid) {
        Ok(loaded) => loaded,
        Err(message) => return error(message),
    };

    let message = format!("{}.{}", parts[0], parts[1]);
    match jsonwebtoken::crypto::verify(parts[2], message.as_bytes(), &decoding_key, algorithm) {
        Ok(true) => Signature::new(SignatureStatus::Valid, key_id.map(|k| format!("verified with key \"{k}\""))),
        Ok(false) => Signature::new(SignatureStatus::Invalid, None),
        Err(e) => error(describe(e.kind(), algorithm)),
    }
}

/// Interprets the key text for `alg`: PEM / certificate, JWK, JWKS (picked by
/// `kid`), or an HMAC secret. Returns the key and the kid it came with.
fn load_key(key: &KeyInput, alg: Algorithm, kid: Option<&str>) -> Result<(DecodingKey, Option<String>), String> {
    let text = key.value.trim();
    let family = alg.family();
    let hmac = family == AlgorithmFamily::Hmac;
    // Using a public key as an HMAC secret would let forged tokens "verify" (alg confusion).
    let needs_secret = || format!("{alg:?} is signed with a shared secret, not a public key");

    if text.starts_with("-----BEGIN") {
        let pem = text.as_bytes();
        let loaded = match family {
            AlgorithmFamily::Hmac => return Err(needs_secret()),
            AlgorithmFamily::Rsa => DecodingKey::from_rsa_pem(pem),
            AlgorithmFamily::Ec => DecodingKey::from_ec_pem(pem),
            AlgorithmFamily::Ed => DecodingKey::from_ed_pem(pem),
        };
        return loaded.map(|k| (k, None)).map_err(|e| format!("cannot read the PEM key: {}", describe(e.kind(), alg)));
    }

    if let Some(json) = jwk_json(text) {
        let jwk = pick_jwk(json, kid)?;
        if hmac && !matches!(jwk.algorithm, AlgorithmParameters::OctetKey(_)) {
            return Err(needs_secret());
        }
        let key_id = jwk.common.key_id.clone();
        return DecodingKey::from_jwk(&jwk)
            .map(|k| (k, key_id))
            .map_err(|e| format!("cannot use the JWK: {}", describe(e.kind(), alg)));
    }

    if !hmac {
        return Err(format!("{alg:?} needs a public key: PEM, certificate, JWK or JWKS"));
    }
    DecodingKey::from_secret(&secret_bytes(key)?).map(|k| (k, None)).map_err(|e| describe(e.kind(), alg))
}

/// HMAC secret bytes. UTF-8 secrets are used exactly as typed; encoded ones may be wrapped or padded.
pub(super) fn secret_bytes(key: &KeyInput) -> Result<Vec<u8>, String> {
    let raw = if key.secret_encoding == Encoding::Utf8 { key.value.as_str() } else { key.value.trim() };
    encoding::decode(raw, key.secret_encoding).map_err(|e| format!("secret: {e}"))
}

/// The key text as JSON, when it is a JWK (`kty`) or a JWKS (`keys`).
fn jwk_json(text: &str) -> Option<Value> {
    if !text.starts_with('{') {
        return None;
    }
    serde_json::from_str::<Value>(text).ok().filter(|v| v.get("kty").is_some() || v.get("keys").is_some())
}

/// The JWK itself, or the JWKS member matching `kid` (or its only member).
fn pick_jwk(json: Value, kid: Option<&str>) -> Result<Jwk, String> {
    if json.get("keys").is_none() {
        return serde_json::from_value(json).map_err(|e| format!("invalid JWK: {e}"));
    }
    let set: JwkSet = serde_json::from_value(json).map_err(|e| format!("invalid JWKS: {e}"))?;
    match kid {
        Some(kid) => set.find(kid).cloned().ok_or_else(|| {
            let kids: Vec<&str> = set.keys.iter().filter_map(|k| k.common.key_id.as_deref()).collect();
            format!("no key with kid \"{kid}\" in the JWKS (it has: {})", kids.join(", "))
        }),
        None if set.keys.len() == 1 => Ok(set.keys[0].clone()),
        None => Err("the token has no \"kid\" to pick a key from the JWKS; paste a single JWK instead".into()),
    }
}

pub(super) fn describe(kind: &ErrorKind, alg: Algorithm) -> String {
    match kind {
        ErrorKind::InvalidKeyFormat | ErrorKind::InvalidAlgorithm => format!("the key does not fit {alg:?}"),
        ErrorKind::InvalidRsaKey(reason) => format!("invalid RSA key ({reason})"),
        ErrorKind::InvalidEcdsaKey => format!("invalid EC key, or its curve does not fit {alg:?}"),
        ErrorKind::InvalidEddsaKey => "invalid Ed25519 key".into(),
        ErrorKind::Base64(_) => "the signature is not valid base64url".into(),
        other => format!("{other:?}"),
    }
}

#[cfg(test)]
mod tests {
    use base64::Engine;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use jsonwebtoken::{EncodingKey, Header, encode};
    use serde_json::json;

    use super::*;

    const RSA_PRIVATE: &str = include_str!("testdata/rsa.pem");
    const RSA_PUBLIC: &str = include_str!("testdata/rsa.pub.pem");
    const EC_PRIVATE: &str = include_str!("testdata/ec.pem");
    const EC_PUBLIC: &str = include_str!("testdata/ec.pub.pem");
    const ED_PRIVATE: &str = include_str!("testdata/ed.pem");
    const ED_PUBLIC: &str = include_str!("testdata/ed.pub.pem");

    fn b64(s: &str) -> String {
        URL_SAFE_NO_PAD.encode(s)
    }

    fn sign(alg: Algorithm, key: &EncodingKey, kid: Option<&str>) -> String {
        let mut header = Header::new(alg);
        header.kid = kid.map(Into::into);
        encode(&header, &json!({ "sub": "42", "exp": 1_900_000_000 }), key).unwrap()
    }

    fn run_with(token: &str, key: Option<&str>, secret_encoding: Encoding) -> JwtResponse {
        let key = key.map(|value| KeyInput { value: value.into(), secret_encoding });
        run(&JwtRequest { token: token.into(), key }).unwrap()
    }

    fn status(token: &str, key: &str) -> Signature {
        run_with(token, Some(key), Encoding::Utf8).signature
    }

    fn error_of(token: &str) -> String {
        run(&JwtRequest { token: token.into(), key: None }).unwrap_err().message
    }

    #[test]
    fn decodes_keeping_key_order_and_big_numbers() {
        let token = format!("{}.{}.sig", b64(r#"{"typ":"JWT","alg":"HS256"}"#), b64(r#"{"z":1,"a":12345678901234567890}"#));
        let res = run_with(&token, None, Encoding::Utf8);
        assert_eq!(res.header, "{\n  \"typ\": \"JWT\",\n  \"alg\": \"HS256\"\n}");
        assert_eq!(res.payload, "{\n  \"z\": 1,\n  \"a\": 12345678901234567890\n}");
        assert!(res.payload_is_json);
        assert_eq!(res.alg.as_deref(), Some("HS256"));
        assert_eq!(res.signature, Signature::new(SignatureStatus::NotChecked, None));
    }

    #[test]
    fn shows_a_non_json_payload_as_text() {
        let res = run_with(&format!("{}.{}.x", b64(r#"{"alg":"HS256"}"#), b64("hello")), None, Encoding::Utf8);
        assert_eq!((res.payload.as_str(), res.payload_is_json), ("hello", false));
    }

    #[test]
    fn accepts_bearer_prefix_and_wrapped_tokens() {
        let token = sign(Algorithm::HS256, &EncodingKey::from_secret(b"k").unwrap(), None);
        let (a, b) = token.split_at(20);
        let pasted = format!("  Bearer {a}\n  {b}\n");
        assert_eq!(status(&pasted, "k").status, SignatureStatus::Valid);
    }

    #[test]
    fn accepts_quoted_tokens_and_whole_header_lines() {
        let token = sign(Algorithm::HS256, &EncodingKey::from_secret(b"k").unwrap(), None);
        for pasted in [
            format!("\"{token}\""),
            format!("'{token}'"),
            format!("`{token}`"),
            format!("Authorization: Bearer {token}"),
            format!("authorization: \"Bearer {token}\""),
            format!("\"Bearer {token}\","),
        ] {
            let pasted = pasted.trim_end_matches(',');
            assert_eq!(status(pasted, "k").status, SignatureStatus::Valid, "{pasted}");
        }
    }

    #[test]
    fn rejects_malformed_tokens() {
        assert!(error_of("abc").contains("found 1"));
        assert!(error_of("a.b.c.d.e").contains("JWE"));
        assert!(error_of("@@.e30.x").contains("header is not valid base64url"));
        assert!(error_of(&format!("{}.e30.x", b64("[1]"))).contains("header is not a JSON object"));
        assert!(error_of(&format!("{}..x", b64(r#"{"alg":"HS256"}"#))).contains("payload is empty"));
    }

    #[test]
    fn verifies_hmac_secrets_in_each_encoding() {
        let token = sign(Algorithm::HS256, &EncodingKey::from_secret(b"secret").unwrap(), None);
        assert_eq!(status(&token, "secret").status, SignatureStatus::Valid);
        assert_eq!(status(&token, "wrong").status, SignatureStatus::Invalid);
        assert_eq!(status(&token, "secret ").status, SignatureStatus::Invalid, "UTF-8 secrets are exact");
        assert_eq!(run_with(&token, Some("c2VjcmV0"), Encoding::Base64).signature.status, SignatureStatus::Valid);
        assert_eq!(run_with(&token, Some("736563726574"), Encoding::Hex).signature.status, SignatureStatus::Valid);

        let hs512 = sign(Algorithm::HS512, &EncodingKey::from_secret(b"secret").unwrap(), None);
        assert_eq!(status(&hs512, "secret").status, SignatureStatus::Valid);
    }

    #[test]
    fn detects_tampering() {
        let token = sign(Algorithm::HS256, &EncodingKey::from_secret(b"secret").unwrap(), None);
        let parts: Vec<&str> = token.split('.').collect();
        let forged = format!("{}.{}.{}", parts[0], b64(r#"{"sub":"admin"}"#), parts[2]);
        assert_eq!(status(&forged, "secret").status, SignatureStatus::Invalid);
    }

    #[test]
    fn verifies_rsa_pkcs1_and_pss_with_pem() {
        let key = EncodingKey::from_rsa_pem(RSA_PRIVATE.as_bytes()).unwrap();
        for alg in [Algorithm::RS256, Algorithm::RS512, Algorithm::PS256] {
            assert_eq!(status(&sign(alg, &key, None), RSA_PUBLIC).status, SignatureStatus::Valid, "{alg:?}");
        }
    }

    #[test]
    fn verifies_ecdsa_and_eddsa_with_pem() {
        let ec = sign(Algorithm::ES256, &EncodingKey::from_ec_pem(EC_PRIVATE.as_bytes()).unwrap(), None);
        assert_eq!(status(&ec, EC_PUBLIC).status, SignatureStatus::Valid);
        let ed = sign(Algorithm::EdDSA, &EncodingKey::from_ed_pem(ED_PRIVATE.as_bytes()).unwrap(), None);
        assert_eq!(status(&ed, ED_PUBLIC).status, SignatureStatus::Valid);
        // An Ed25519 key for an ES256 token.
        assert_eq!(status(&ec, ED_PUBLIC).status, SignatureStatus::Error);
    }

    #[test]
    fn verifies_with_a_jwk_or_a_jwks_member_picked_by_kid() {
        let key = EncodingKey::from_rsa_pem(RSA_PRIVATE.as_bytes()).unwrap();
        let mut jwk = Jwk::from_encoding_key(&key, Algorithm::RS256).unwrap();
        jwk.common.key_id = Some("k2".into());
        let mut other = jwk.clone();
        other.common.key_id = Some("k1".into());
        let token = sign(Algorithm::RS256, &key, Some("k2"));

        assert_eq!(status(&token, &serde_json::to_string(&jwk).unwrap()).status, SignatureStatus::Valid);
        let jwks = serde_json::to_string(&json!({ "keys": [other, jwk] })).unwrap();
        assert_eq!(
            status(&token, &jwks),
            Signature::new(SignatureStatus::Valid, Some("verified with key \"k2\"".into()))
        );

        let unknown = sign(Algorithm::RS256, &key, Some("k9"));
        let res = status(&unknown, &jwks);
        assert_eq!(res.status, SignatureStatus::Error);
        assert!(res.message.unwrap().contains("no key with kid \"k9\" in the JWKS (it has: k1, k2)"));
    }

    #[test]
    fn refuses_a_public_key_for_hmac_tokens() {
        // Classic alg confusion: an HS256 token "signed" with the RSA public key text.
        let forged = sign(Algorithm::HS256, &EncodingKey::from_secret(RSA_PUBLIC.trim().as_bytes()).unwrap(), None);
        let res = status(&forged, RSA_PUBLIC);
        assert_eq!(res.status, SignatureStatus::Error);
        assert!(res.message.unwrap().contains("shared secret"));
    }

    #[test]
    fn needs_a_public_key_for_asymmetric_tokens() {
        let token = sign(Algorithm::RS256, &EncodingKey::from_rsa_pem(RSA_PRIVATE.as_bytes()).unwrap(), None);
        let res = status(&token, "just a secret");
        assert_eq!(res.status, SignatureStatus::Error);
        assert!(res.message.unwrap().contains("needs a public key"));
        assert_eq!(status(&token, EC_PUBLIC).status, SignatureStatus::Error);
    }

    #[test]
    fn reports_unsigned_and_unknown_algorithms() {
        let none = format!("{}.{}.", b64(r#"{"alg":"none"}"#), b64("{}"));
        assert_eq!(run_with(&none, None, Encoding::Utf8).signature.status, SignatureStatus::Unsigned);
        let odd = format!("{}.{}.x", b64(r#"{"alg":"XY1"}"#), b64("{}"));
        assert!(status(&odd, "k").message.unwrap().contains("unsupported algorithm \"XY1\""));
        let missing = format!("{}.{}.x", b64(r#"{"typ":"JWT"}"#), b64("{}"));
        assert_eq!(status(&missing, "k").status, SignatureStatus::Error);
    }
}
