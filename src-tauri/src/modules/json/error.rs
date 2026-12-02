use serde::ser::SerializeStruct;
use serde::{Serialize, Serializer};

#[derive(Debug, PartialEq, Eq)]
pub struct JsonError {
    pub reason: String,
    /// 1-based, as reported by serde_json.
    pub line: usize,
    pub column: usize,
}

impl std::fmt::Display for JsonError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        if self.line == 0 {
            f.write_str(&self.reason) // request errors have no position
        } else {
            write!(f, "line {}, column {}: {}", self.line, self.column, self.reason)
        }
    }
}

impl std::error::Error for JsonError {}

impl JsonError {
    /// Malformed request (not malformed JSON); reported without a position.
    pub fn request(reason: impl Into<String>) -> Self {
        JsonError { reason: format!("invalid request: {}", reason.into()), line: 0, column: 0 }
    }

    /// The query doesn't read or finds nothing (the JSON itself is fine); no position.
    pub fn query(reason: impl Into<String>) -> Self {
        JsonError { reason: reason.into(), line: 0, column: 0 }
    }
}

impl From<serde_json::Error> for JsonError {
    fn from(e: serde_json::Error) -> Self {
        // serde_json appends " at line X column Y"; we report those as fields.
        let full = e.to_string();
        let reason = full.rfind(" at line ").map_or(full.as_str(), |i| &full[..i]).to_string();
        JsonError { reason, line: e.line(), column: e.column() }
    }
}

/// Serialized as `{ code, message, line, column }` so the editor can mark the line.
impl Serialize for JsonError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut s = serializer.serialize_struct("JsonError", 4)?;
        s.serialize_field("code", "invalidJson")?;
        s.serialize_field("message", &self.to_string())?;
        s.serialize_field("line", &self.line)?;
        s.serialize_field("column", &self.column)?;
        s.end()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_errors_have_no_position_in_message() {
        let e = JsonError::request("unknown mode");
        assert_eq!(e.to_string(), "invalid request: unknown mode");
        assert_eq!(serde_json::to_value(&e).unwrap()["line"], 0);
    }
}
