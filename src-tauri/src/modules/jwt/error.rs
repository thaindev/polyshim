use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

/// The token cannot be decoded, or a new one cannot be made. Key problems
/// while verifying are not errors: they are reported in the response's
/// signature status, alongside the decoded token.
#[derive(Debug, PartialEq, Eq, thiserror::Error)]
#[error("{message}")]
pub struct JwtError {
    pub code: &'static str,
    pub message: String,
}

impl JwtError {
    /// The pasted token cannot be decoded.
    pub fn invalid(message: impl Into<String>) -> Self {
        JwtError { code: "invalidToken", message: message.into() }
    }

    /// The header, payload or key cannot be turned into a signed token.
    pub fn sign(message: impl Into<String>) -> Self {
        JwtError { code: "signFailed", message: message.into() }
    }
}

/// Serialized to the frontend as `{ code, message }`, like other tool errors.
impl Serialize for JwtError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("JwtError", 2)?;
        s.serialize_field("code", self.code)?;
        s.serialize_field("message", &self.message)?;
        s.end()
    }
}
