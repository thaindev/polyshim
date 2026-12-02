use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

pub type Result<T> = std::result::Result<T, CodecError>;

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum CodecError {
    #[error("invalid {format}: {reason}")]
    InvalidInput { format: &'static str, reason: String },
}

impl CodecError {
    pub fn invalid(format: &'static str, reason: impl ToString) -> Self {
        CodecError::InvalidInput { format, reason: reason.to_string() }
    }

    pub fn code(&self) -> &'static str {
        match self {
            CodecError::InvalidInput { .. } => "invalidInput",
        }
    }
}

/// Serialized to the frontend as `{ code, message }`, like other tool errors.
impl Serialize for CodecError {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("CodecError", 2)?;
        s.serialize_field("code", self.code())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}
