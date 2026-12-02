//! Request contract with the frontend (`src/shared/lib/json.ts`; keep in sync).
//!
//! Inputs can be tens of megabytes, so the IPC skips JSON encoding: the body is
//! the raw UTF-8 input, options travel as headers, and the result is returned
//! as raw UTF-8 bytes.

use tauri::http::HeaderMap;

pub const MODE_HEADER: &str = "x-json-mode";
pub const INDENT_HEADER: &str = "x-json-indent";
pub const SORT_KEYS_HEADER: &str = "x-json-sort-keys";
/// Optional ("true" / absent): write \uXXXX escapes in strings as the characters.
pub const UNESCAPE_HEADER: &str = "x-json-unescape";
/// Optional, percent-encoded (headers are ASCII): a path selecting part of the document.
pub const QUERY_HEADER: &str = "x-json-query";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Beautify,
    Minify,
    /// Minified, then written as a JSON string literal ("{\"a\":1}"), to embed in code or a field.
    Escape,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Indent {
    Two,
    Four,
    Tab,
}

impl Indent {
    pub fn as_str(self) -> &'static str {
        match self {
            Indent::Two => "  ",
            Indent::Four => "    ",
            Indent::Tab => "\t",
        }
    }
}

#[derive(Debug, Clone)]
pub struct JsonRequest {
    pub mode: Mode,
    pub indent: Indent,
    /// Order object keys A→Z, recursively.
    pub sort_keys: bool,
    /// Write strings' \uXXXX escapes as the characters (for reading; off keeps them exactly).
    pub unescape: bool,
    /// Only the part of the document at this path (`items[0].sku`, `$.items[*].price`); empty: all of it.
    pub query: String,
    pub input: String,
}

impl JsonRequest {
    pub fn from_ipc(headers: &HeaderMap, body: &[u8]) -> Result<Self, String> {
        let header = |name: &str| headers.get(name).and_then(|v| v.to_str().ok()).unwrap_or("");
        let mode = match header(MODE_HEADER) {
            "beautify" => Mode::Beautify,
            "minify" => Mode::Minify,
            "escape" => Mode::Escape,
            other => return Err(format!("unknown mode {other:?}")),
        };
        let indent = match header(INDENT_HEADER) {
            "two" => Indent::Two,
            "four" => Indent::Four,
            "tab" => Indent::Tab,
            other => return Err(format!("unknown indent {other:?}")),
        };
        let sort_keys = match header(SORT_KEYS_HEADER) {
            "true" => true,
            "false" => false,
            other => return Err(format!("invalid sort-keys flag {other:?}")),
        };
        let unescape = match header(UNESCAPE_HEADER) {
            "true" => true,
            "false" | "" => false,
            other => return Err(format!("invalid unescape flag {other:?}")),
        };
        let query = percent_encoding::percent_decode_str(header(QUERY_HEADER))
            .decode_utf8()
            .map_err(|_| "the query is not valid UTF-8".to_string())?
            .into_owned();
        let input = String::from_utf8(body.to_vec()).map_err(|_| "input is not valid UTF-8".to_string())?;
        Ok(JsonRequest { mode, indent, sort_keys, unescape, query, input })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::http::HeaderValue;

    fn headers(mode: &'static str, indent: &'static str, sort: &'static str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert(MODE_HEADER, HeaderValue::from_static(mode));
        h.insert(INDENT_HEADER, HeaderValue::from_static(indent));
        h.insert(SORT_KEYS_HEADER, HeaderValue::from_static(sort));
        h
    }

    #[test]
    fn parses_headers_and_body() {
        let req = JsonRequest::from_ipc(&headers("beautify", "four", "true"), "{\"é\":1}".as_bytes()).unwrap();
        assert_eq!((req.mode, req.indent, req.sort_keys, req.unescape), (Mode::Beautify, Indent::Four, true, false));
        let mut h = headers("minify", "two", "false");
        h.insert(UNESCAPE_HEADER, HeaderValue::from_static("true"));
        assert!(JsonRequest::from_ipc(&h, b"{}").unwrap().unescape);
        h.insert(QUERY_HEADER, HeaderValue::from_static("items%5B0%5D.t%C3%AAn"));
        assert_eq!(JsonRequest::from_ipc(&h, b"{}").unwrap().query, "items[0].tên");
        assert_eq!(req.input, "{\"é\":1}");
    }

    #[test]
    fn rejects_bad_options_and_non_utf8() {
        assert!(JsonRequest::from_ipc(&headers("pretty", "two", "false"), b"{}").is_err());
        assert!(JsonRequest::from_ipc(&headers("minify", "eight", "false"), b"{}").is_err());
        assert!(JsonRequest::from_ipc(&headers("minify", "two", "yes"), b"{}").is_err());
        assert!(JsonRequest::from_ipc(&HeaderMap::new(), b"{}").is_err());
        assert!(JsonRequest::from_ipc(&headers("minify", "two", "false"), &[0xff]).is_err());
    }
}
