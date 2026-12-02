use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

use crate::common::encoding::EncodingError;

pub type Result<T> = std::result::Result<T, CryptoError>;

#[derive(Debug, thiserror::Error)]
pub enum CryptoError {
    #[error("{field}: {source}")]
    Encoding {
        field: &'static str,
        source: EncodingError,
    },
    #[error("{0} is required")]
    Missing(&'static str),
    #[error("key must be {expected} bytes, got {actual}")]
    InvalidKeyLength { expected: usize, actual: usize },
    #[error("IV/nonce must be {expected} bytes, got {actual}")]
    InvalidIvLength { expected: usize, actual: usize },
    #[error("{0}")]
    InvalidData(String),
    #[error("{0}")]
    InvalidParams(String),
    #[error("authentication failed: wrong key, IV/nonce, AAD or corrupted data")]
    AuthenticationFailed,
    #[error("bad padding: usually a wrong key or IV")]
    BadPadding,
    #[error("internal error: {0}")]
    Internal(String),
}

impl CryptoError {
    /// Stable identifier the UI can branch on; the message is for humans.
    pub fn code(&self) -> &'static str {
        match self {
            CryptoError::Encoding { .. } => "encoding",
            CryptoError::Missing(_) => "missing",
            CryptoError::InvalidKeyLength { .. } => "invalidKeyLength",
            CryptoError::InvalidIvLength { .. } => "invalidIvLength",
            CryptoError::InvalidData(_) => "invalidData",
            CryptoError::InvalidParams(_) => "invalidParams",
            CryptoError::AuthenticationFailed => "authenticationFailed",
            CryptoError::BadPadding => "badPadding",
            CryptoError::Internal(_) => "internal",
        }
    }

    pub fn encoding(field: &'static str) -> impl FnOnce(EncodingError) -> Self {
        move |source| CryptoError::Encoding { field, source }
    }
}

/// Serialized to the frontend as `{ code, message }`.
impl Serialize for CryptoError {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("CryptoError", 2)?;
        s.serialize_field("code", self.code())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_code_and_message() {
        let json = serde_json::to_value(CryptoError::InvalidKeyLength { expected: 32, actual: 3 })
            .unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "code": "invalidKeyLength",
                "message": "key must be 32 bytes, got 3"
            })
        );
    }
}
