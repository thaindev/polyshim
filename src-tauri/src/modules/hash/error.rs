use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

use crate::common::encoding::EncodingError;

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
pub enum HashError {
    #[error("input: {0}")]
    Input(EncodingError),
    #[error("HMAC key: {0}")]
    Key(EncodingError),
    #[error("invalid request: {0}")]
    Request(String),
}

impl HashError {
    pub fn code(&self) -> &'static str {
        match self {
            HashError::Input(_) => "invalidInput",
            HashError::Key(_) => "invalidKey",
            HashError::Request(_) => "invalidRequest",
        }
    }
}

/// Serialized to the frontend as `{ code, message }`, like other tool errors.
impl Serialize for HashError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("HashError", 2)?;
        s.serialize_field("code", self.code())?;
        s.serialize_field("message", &self.to_string())?;
        s.end()
    }
}
