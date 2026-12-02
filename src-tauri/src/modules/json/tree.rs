//! Tree view data for the frontend (`src/shared/lib/jsonTree.ts`; keep in sync).
//!
//! A struct-of-arrays binary, so the UI wraps it in typed arrays instead of
//! creating an object per node (a 15 MB document has about a million nodes).
//! Little-endian; nodes are numbered in document order, the root is 0:
//!
//! ```text
//! u32       node count (n)
//! u32       byte length of the strings blob
//! u32[n]    end          id just past the node's subtree (children: id+1, then end[child], …)
//! u32[n]    child_count
//! u32[n]    key_start    object member key, decoded; NONE for the root and array items
//! u32[n]    key_end
//! u32[n]    text_start   scalar text: string contents decoded, numbers as written; NONE otherwise
//! u32[n]    text_end
//! u8[n]     kind         see the constants below
//! u8[]      strings      UTF-8; the offsets above count UTF-16 code units, so the UI decodes
//!                        the blob once and slices it
//! ```
//!
//! Lossless like the formatter: numbers keep every digit, duplicate keys and
//! key order are kept.

use std::borrow::Cow;

use super::error::JsonError;
use super::service::{Node, Parser, validate};

/// No key / no text.
pub const NONE: u32 = u32::MAX;

pub const OBJECT: u8 = 0;
pub const ARRAY: u8 = 1;
pub const STRING: u8 = 2;
pub const NUMBER: u8 = 3;
pub const TRUE: u8 = 4;
pub const FALSE: u8 = 5;
pub const NULL: u8 = 6;

pub fn build(input: &str) -> Result<Vec<u8>, JsonError> {
    validate(input)?;
    let root = Parser::new(input).value();
    let mut writer = Writer::default();
    writer.node(&root, None);
    Ok(writer.finish())
}

#[derive(Default)]
struct Writer {
    end: Vec<u32>,
    child_count: Vec<u32>,
    key_start: Vec<u32>,
    key_end: Vec<u32>,
    text_start: Vec<u32>,
    text_end: Vec<u32>,
    kind: Vec<u8>,
    strings: String,
    /// Length of `strings` in UTF-16 code units.
    strings_utf16: u32,
}

impl Writer {
    /// Appends `s` to the blob; returns its UTF-16 range.
    fn push_text(&mut self, s: &str) -> (u32, u32) {
        let start = self.strings_utf16;
        self.strings.push_str(s);
        let len = if s.is_ascii() { s.len() } else { s.encode_utf16().count() };
        self.strings_utf16 += len as u32;
        (start, self.strings_utf16)
    }

    /// Depth is bounded by `validate` (`MAX_DEPTH`).
    fn node(&mut self, node: &Node, key: Option<&str>) {
        let id = self.kind.len();
        let (key_start, key_end) = key.map_or((NONE, NONE), |raw| self.push_text(&unquote(raw)));
        let (kind, child_count, (text_start, text_end)) = match node {
            Node::Object(entries) => (OBJECT, entries.len(), (NONE, NONE)),
            Node::Array(items) => (ARRAY, items.len(), (NONE, NONE)),
            Node::Scalar(raw) => match raw.as_bytes()[0] {
                b'"' => (STRING, 0, self.push_text(&unquote(raw))),
                b't' => (TRUE, 0, (NONE, NONE)),
                b'f' => (FALSE, 0, (NONE, NONE)),
                b'n' => (NULL, 0, (NONE, NONE)),
                _ => (NUMBER, 0, self.push_text(raw)),
            },
        };
        self.kind.push(kind);
        self.child_count.push(child_count as u32);
        self.key_start.push(key_start);
        self.key_end.push(key_end);
        self.text_start.push(text_start);
        self.text_end.push(text_end);
        self.end.push(0); // set once the subtree is written

        match node {
            Node::Object(entries) => entries.iter().for_each(|(k, v)| self.node(v, Some(k))),
            Node::Array(items) => items.iter().for_each(|v| self.node(v, None)),
            Node::Scalar(_) => {}
        }
        self.end[id] = self.kind.len() as u32;
    }

    fn finish(self) -> Vec<u8> {
        let n = self.kind.len();
        let mut out = Vec::with_capacity(8 + n * 25 + self.strings.len());
        out.extend_from_slice(&(n as u32).to_le_bytes());
        out.extend_from_slice(&(self.strings.len() as u32).to_le_bytes());
        for array in [&self.end, &self.child_count, &self.key_start, &self.key_end, &self.text_start, &self.text_end] {
            for v in array {
                out.extend_from_slice(&v.to_le_bytes());
            }
        }
        out.extend_from_slice(&self.kind);
        out.extend_from_slice(self.strings.as_bytes());
        out
    }
}

/// Contents of a string literal (quotes included in `raw`), unescaped only when it has escapes.
fn unquote(raw: &str) -> Cow<'_, str> {
    if raw.contains('\\') {
        Cow::Owned(serde_json::from_str(raw).unwrap_or_default())
    } else {
        Cow::Borrowed(&raw[1..raw.len() - 1])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Decoded form of the binary, for assertions.
    #[derive(Debug, PartialEq)]
    struct Row {
        kind: u8,
        end: u32,
        child_count: u32,
        key: Option<String>,
        text: Option<String>,
    }

    fn decode(bytes: &[u8]) -> Vec<Row> {
        let u32_at = |i: usize| u32::from_le_bytes(bytes[i..i + 4].try_into().unwrap());
        let n = u32_at(0) as usize;
        let strings_len = u32_at(4) as usize;
        let array = |k: usize| (0..n).map(|i| u32_at(8 + (k * n + i) * 4)).collect::<Vec<_>>();
        let (end, count, ks, ke, ts, te) = (array(0), array(1), array(2), array(3), array(4), array(5));
        let kinds = &bytes[8 + 24 * n..8 + 25 * n];
        let blob = std::str::from_utf8(&bytes[8 + 25 * n..]).unwrap();
        assert_eq!(blob.len(), strings_len);
        let utf16: Vec<u16> = blob.encode_utf16().collect();
        let slice = |s: u32, e: u32| (s != NONE).then(|| String::from_utf16(&utf16[s as usize..e as usize]).unwrap());
        (0..n)
            .map(|i| Row { kind: kinds[i], end: end[i], child_count: count[i], key: slice(ks[i], ke[i]), text: slice(ts[i], te[i]) })
            .collect()
    }

    fn tree(input: &str) -> Vec<Row> {
        decode(&build(input).unwrap())
    }

    fn row(kind: u8, end: u32, child_count: u32, key: Option<&str>, text: Option<&str>) -> Row {
        Row { kind, end, child_count, key: key.map(Into::into), text: text.map(Into::into) }
    }

    #[test]
    fn lays_out_nodes_in_document_order_with_subtree_ends() {
        assert_eq!(
            tree(r#"{"a":[1,"x"],"b":{"c":true},"d":false,"e":null}"#),
            vec![
                row(OBJECT, 8, 4, None, None),
                row(ARRAY, 4, 2, Some("a"), None),
                row(NUMBER, 3, 0, None, Some("1")),
                row(STRING, 4, 0, None, Some("x")),
                row(OBJECT, 6, 1, Some("b"), None),
                row(TRUE, 6, 0, Some("c"), None),
                row(FALSE, 7, 0, Some("d"), None),
                row(NULL, 8, 0, Some("e"), None),
            ]
        );
    }

    #[test]
    fn keeps_big_numbers_and_duplicate_keys() {
        let rows = tree(r#"{"id":12345678901234567890,"id":-1.50e+3}"#);
        let members: Vec<_> = rows[1..].iter().map(|r| (r.key.as_deref(), r.text.as_deref())).collect();
        assert_eq!(members, [(Some("id"), Some("12345678901234567890")), (Some("id"), Some("-1.50e+3"))]);
    }

    #[test]
    fn decodes_escapes_in_keys_and_strings() {
        let rows = tree(r#"{"\u0041\n":"say \"hi\" \ud83d\ude00"}"#);
        assert_eq!(rows[1].key.as_deref(), Some("A\n"));
        assert_eq!(rows[1].text.as_deref(), Some("say \"hi\" 😀"));
    }

    #[test]
    fn offsets_count_utf16_units_for_non_ascii_text() {
        // é is 2 UTF-8 bytes but 1 UTF-16 unit; 😀 is 4 bytes but 2 units.
        let rows = tree(r#"{"é":"😀x","k":"ascii"}"#);
        assert_eq!(rows[1].key.as_deref(), Some("é"));
        assert_eq!(rows[1].text.as_deref(), Some("😀x"));
        assert_eq!(rows[2].key.as_deref(), Some("k"));
        assert_eq!(rows[2].text.as_deref(), Some("ascii"));
    }

    #[test]
    fn handles_empty_containers_and_top_level_scalars() {
        assert_eq!(tree("[]"), vec![row(ARRAY, 1, 0, None, None)]);
        assert_eq!(tree(" \"s\" "), vec![row(STRING, 1, 0, None, Some("s"))]);
        assert_eq!(tree("42"), vec![row(NUMBER, 1, 0, None, Some("42"))]);
    }

    #[test]
    fn rejects_invalid_json_with_position() {
        let e = build("{\n  \"a\": }").unwrap_err();
        assert_eq!(e.line, 2);
        assert!(build("").is_err());
    }

    /// `cargo test --release --lib json_tree_timings -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn json_tree_timings() {
        for mb in [1, 10, 50] {
            let item = r#"{"id":123,"name":"user name","email":"user@example.com","active":true,"score":1.5,"tags":["a","b","c"],"address":{"city":"Hanoi","zip":"100000"}}"#;
            let count = mb * 1_000_000 / item.len();
            let input = format!("[{}]", vec![item; count].join(","));
            let start = std::time::Instant::now();
            let bytes = build(&input).unwrap();
            println!("{mb:>3} MB: {:>6.1} ms, {} nodes, {:.1} MB out", start.elapsed().as_secs_f64() * 1e3, u32::from_le_bytes(bytes[0..4].try_into().unwrap()), bytes.len() as f64 / 1e6);
        }
    }
}
