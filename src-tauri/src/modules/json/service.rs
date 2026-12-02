//! Lossless JSON formatting.
//!
//! Input is validated with serde_json (for error positions), then parsed into
//! a tree that keeps every scalar's original text. Numbers keep every digit
//! (JS `JSON.parse` rounds integers above 2^53), strings keep their escapes,
//! and key order and duplicate keys are preserved unless sorting is asked for.

use serde::de::IgnoredAny;

use super::error::JsonError;
use super::types::{JsonRequest, Mode};

pub fn run(req: &JsonRequest) -> Result<String, JsonError> {
    // A byte-order mark (files saved by Windows tools) isn't part of the JSON.
    let input = req.input.strip_prefix('\u{feff}').unwrap_or(&req.input);
    validate(input)?;
    let mut root = Parser::new(input).value();
    if req.sort_keys {
        root.sort_keys();
    }
    let indent = match req.mode {
        Mode::Beautify => Some(req.indent.as_str()),
        Mode::Minify | Mode::Escape => None,
    };
    let mut output = String::with_capacity(req.input.len() + req.input.len() / 2);
    let query = req.query.trim();
    if query.is_empty() {
        root.write(&mut output, indent, 0, req.unescape);
    } else {
        let path = parse_path(query).map_err(|reason| JsonError::query(format!("invalid query: {reason}")))?;
        let found = select(&root, &path);
        match found.as_slice() {
            [] => return Err(JsonError::query(format!("nothing matches {query}"))),
            // One value at a plain path is shown as itself; matches of * (or duplicate keys) as an array.
            [one] if !path.iter().any(|s| matches!(s, Step::All)) => one.write(&mut output, indent, 0, req.unescape),
            many => write_container(&mut output, indent, 0, ('[', ']'), many, |out, node| node.write(out, indent, 1, req.unescape)),
        }
    }
    if req.mode == Mode::Escape {
        output = serde_json::to_string(&output).expect("a string always serializes");
    }
    Ok(output)
}

/// One step of a query path.
#[derive(Debug, PartialEq, Eq)]
enum Step {
    /// `.name` or `["name"]`
    Key(String),
    /// `[2]`, `[-1]` (from the end)
    Index(i64),
    /// `.*` or `[*]`: every member or item
    All,
}

/// `items[0].sku`, `$.items[*].price`, `["a.b"][-1]`: optional `$`, then
/// `.name`, `["name"]`, `[n]`, `[-n]`, `.*` / `[*]`.
fn parse_path(path: &str) -> Result<Vec<Step>, String> {
    let mut steps = Vec::new();
    let chars: Vec<char> = path.strip_prefix('$').unwrap_or(path).chars().collect();
    let mut i = 0;
    let name_end = |from: usize| (from..chars.len()).find(|&j| matches!(chars[j], '.' | '[')).unwrap_or(chars.len());
    while i < chars.len() {
        match chars[i] {
            '.' => {
                let end = name_end(i + 1);
                let name: String = chars[i + 1..end].iter().collect();
                match name.as_str() {
                    "" => return Err(format!("a name is missing after the . at {}", i + 1)),
                    "*" => steps.push(Step::All),
                    _ => steps.push(Step::Key(name)),
                }
                i = end;
            }
            '[' => {
                let close = (i..chars.len()).find(|&j| chars[j] == ']').ok_or("a [ is never closed")?;
                let inner: String = chars[i + 1..close].iter().collect::<String>().trim().to_string();
                if inner == "*" {
                    steps.push(Step::All);
                } else if let Ok(n) = inner.parse::<i64>() {
                    steps.push(Step::Index(n));
                } else if inner.len() >= 2 && (inner.starts_with('"') && inner.ends_with('"') || inner.starts_with('\'') && inner.ends_with('\'')) {
                    steps.push(Step::Key(inner[1..inner.len() - 1].to_string()));
                } else {
                    return Err(format!("[{inner}] is not an index, * or a quoted name"));
                }
                i = close + 1;
            }
            // A path may start with a name: `items[0]`.
            _ if i == 0 => {
                let end = name_end(0);
                steps.push(Step::Key(chars[..end].iter().collect()));
                i = end;
            }
            c => return Err(format!("unexpected {c:?} at {}", i + 1)),
        }
    }
    Ok(steps)
}

/// The values at `path`, in document order.
fn select<'n, 'a>(root: &'n Node<'a>, path: &[Step]) -> Vec<&'n Node<'a>> {
    let mut current = vec![root];
    for step in path {
        current = current
            .into_iter()
            .flat_map(|node| -> Vec<&'n Node<'a>> {
                match (step, node) {
                    (Step::Key(name), Node::Object(entries)) => entries
                        .iter()
                        .filter(|(raw, _)| serde_json::from_str::<String>(raw).is_ok_and(|k| &k == name))
                        .map(|(_, v)| v)
                        .collect(),
                    (Step::Index(n), Node::Array(items)) => {
                        let at = if *n < 0 { items.len() as i64 + n } else { *n };
                        usize::try_from(at).ok().and_then(|at| items.get(at)).into_iter().collect()
                    }
                    (Step::All, Node::Object(entries)) => entries.iter().map(|(_, v)| v).collect(),
                    (Step::All, Node::Array(items)) => items.iter().collect(),
                    _ => Vec::new(),
                }
            })
            .collect();
    }
    current
}

/// Deepest nesting accepted (serde_json's own recursion limit). The parser,
/// writer and tree builder below are recursive, so deeper input would overflow
/// the stack and abort the whole app.
pub const MAX_DEPTH: usize = 128;

/// Checks syntax with serde_json, then bounds nesting depth: skipping into
/// `IgnoredAny` does not apply serde_json's recursion limit.
pub fn validate(input: &str) -> Result<(), JsonError> {
    serde_json::from_str::<IgnoredAny>(input).map_err(JsonError::from)?;
    check_depth(input)
}

/// Input is valid JSON here, so brackets outside strings are structural.
fn check_depth(input: &str) -> Result<(), JsonError> {
    let bytes = input.as_bytes();
    let (mut depth, mut in_string, mut i) = (0usize, false, 0usize);
    while i < bytes.len() {
        match (in_string, bytes[i]) {
            (true, b'\\') => i += 1,
            (true, b'"') | (false, b'"') => in_string = !in_string,
            (false, b'[' | b'{') => {
                depth += 1;
                if depth > MAX_DEPTH {
                    let line_start = input[..i].rfind('\n').map_or(0, |n| n + 1);
                    return Err(JsonError {
                        reason: format!("nested more than {MAX_DEPTH} levels deep"),
                        line: input[..i].matches('\n').count() + 1,
                        column: input[line_start..=i].chars().count(),
                    });
                }
            }
            (false, b']' | b'}') => depth -= 1,
            _ => {}
        }
        i += 1;
    }
    Ok(())
}

/// JSON tree borrowing raw text from the input. Also read by `tree`.
pub(super) enum Node<'a> {
    /// Keys are raw string literals, quotes and escapes included.
    Object(Vec<(&'a str, Node<'a>)>),
    Array(Vec<Node<'a>>),
    /// String, number, true, false or null, exactly as written.
    Scalar(&'a str),
}

impl Node<'_> {
    /// Recursively orders object keys by code point (like jq -S); stable, so duplicates keep their order.
    fn sort_keys(&mut self) {
        match self {
            Node::Object(entries) => {
                entries.sort_by_cached_key(|(raw, _)| serde_json::from_str::<String>(raw).unwrap_or_default());
                entries.iter_mut().for_each(|(_, v)| v.sort_keys());
            }
            Node::Array(items) => items.iter_mut().for_each(Node::sort_keys),
            Node::Scalar(_) => {}
        }
    }

    fn write(&self, out: &mut String, indent: Option<&str>, depth: usize, unescape: bool) {
        match self {
            Node::Scalar(raw) => out.push_str(&literal(raw, unescape)),
            Node::Object(entries) => write_container(out, indent, depth, ('{', '}'), entries, |out, (key, value)| {
                out.push_str(&literal(key, unescape));
                out.push_str(if indent.is_some() { ": " } else { ":" });
                value.write(out, indent, depth + 1, unescape);
            }),
            Node::Array(items) => {
                write_container(out, indent, depth, ('[', ']'), items, |out, item| item.write(out, indent, depth + 1, unescape))
            }
        }
    }
}

fn write_container<T>(
    out: &mut String,
    indent: Option<&str>,
    depth: usize,
    (open, close): (char, char),
    children: &[T],
    mut write_child: impl FnMut(&mut String, &T),
) {
    out.push(open);
    if children.is_empty() {
        out.push(close); // {} / [] stay on one line
        return;
    }
    for (i, child) in children.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        newline(out, indent, depth + 1);
        write_child(out, child);
    }
    newline(out, indent, depth);
    out.push(close);
}

/// A scalar as written; with `unescape`, a string's \uXXXX escapes become the
/// characters ("Xin ch\u00e0o" → "Xin chào"). Quotes, backslashes and control
/// characters stay escaped, so the output is still valid JSON. A string that
/// can't be read as text (a lone surrogate, "\ud800") is left as written.
fn literal(raw: &str, unescape: bool) -> std::borrow::Cow<'_, str> {
    if !unescape || !raw.starts_with('"') || !raw.contains("\\u") {
        return raw.into();
    }
    match serde_json::from_str::<String>(raw) {
        Ok(text) => serde_json::to_string(&text).expect("a string always serializes").into(),
        Err(_) => raw.into(),
    }
}

fn newline(out: &mut String, indent: Option<&str>, depth: usize) {
    if let Some(indent) = indent {
        out.push('\n');
        for _ in 0..depth {
            out.push_str(indent);
        }
    }
}

/// Parser for input already validated by serde_json, so it never sees malformed JSON.
pub(super) struct Parser<'a> {
    src: &'a str,
    pos: usize,
}

impl<'a> Parser<'a> {
    pub(super) fn new(src: &'a str) -> Self {
        Parser { src, pos: 0 }
    }

    fn peek(&self) -> u8 {
        self.src.as_bytes()[self.pos]
    }

    fn skip_whitespace(&mut self) {
        while self.pos < self.src.len() && matches!(self.peek(), b' ' | b'\t' | b'\n' | b'\r') {
            self.pos += 1;
        }
    }

    pub(super) fn value(&mut self) -> Node<'a> {
        self.skip_whitespace();
        match self.peek() {
            b'{' => {
                let mut entries = Vec::new();
                self.container(b'}', |p| {
                    let key = p.string();
                    p.skip_whitespace();
                    p.pos += 1; // ':'
                    entries.push((key, p.value()));
                });
                Node::Object(entries)
            }
            b'[' => {
                let mut items = Vec::new();
                self.container(b']', |p| items.push(p.value()));
                Node::Array(items)
            }
            b'"' => Node::Scalar(self.string()),
            _ => {
                let start = self.pos;
                while self.pos < self.src.len() && !matches!(self.peek(), b',' | b'}' | b']' | b' ' | b'\t' | b'\n' | b'\r') {
                    self.pos += 1;
                }
                Node::Scalar(&self.src[start..self.pos])
            }
        }
    }

    /// Parses `{...}` / `[...]` children; positioned on the opening bracket.
    fn container(&mut self, close: u8, mut child: impl FnMut(&mut Self)) {
        self.pos += 1;
        loop {
            self.skip_whitespace();
            match self.peek() {
                b if b == close => {
                    self.pos += 1;
                    return;
                }
                b',' => self.pos += 1,
                _ => {
                    self.skip_whitespace();
                    child(self);
                }
            }
        }
    }

    /// Raw string literal including quotes; positioned on the opening quote.
    fn string(&mut self) -> &'a str {
        self.skip_whitespace();
        let start = self.pos;
        self.pos += 1;
        loop {
            match self.peek() {
                b'\\' => self.pos += 2,
                b'"' => {
                    self.pos += 1;
                    return &self.src[start..self.pos];
                }
                _ => self.pos += 1,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::modules::json::types::Indent;

    fn beautify(s: &str) -> String {
        run(&JsonRequest { mode: Mode::Beautify, indent: Indent::Two, sort_keys: false, unescape: false, query: String::new(), input: s.into() }).unwrap()
    }

    fn minify(s: &str) -> String {
        run(&JsonRequest { mode: Mode::Minify, indent: Indent::Two, sort_keys: false, unescape: false, query: String::new(), input: s.into() }).unwrap()
    }

    #[test]
    fn beautifies_nested_structures() {
        assert_eq!(
            beautify(r#"{"a":1,"b":[true,null,{"c":"x"}]}"#),
            "{\n  \"a\": 1,\n  \"b\": [\n    true,\n    null,\n    {\n      \"c\": \"x\"\n    }\n  ]\n}"
        );
    }

    #[test]
    fn keeps_empty_containers_compact() {
        assert_eq!(beautify(r#"{"a":{ },"b":[ ]}"#), "{\n  \"a\": {},\n  \"b\": []\n}");
        assert_eq!(beautify("[]"), "[]");
    }

    #[test]
    fn leaves_string_contents_untouched() {
        let s = r#"{"k":"a, b: {c} [d] \"q\" \\","ar":"عبدالعزيز بن عسكر"}"#;
        assert_eq!(beautify(s), "{\n  \"k\": \"a, b: {c} [d] \\\"q\\\" \\\\\",\n  \"ar\": \"عبدالعزيز بن عسكر\"\n}");
        assert_eq!(minify(&beautify(s)), s);
    }

    #[test]
    fn is_lossless_for_numbers_order_and_duplicates() {
        let s = r#"{"z":12345678901234567890,"a":1.0e-7,"z":-0.10}"#;
        assert_eq!(minify(&beautify(s)), s);
    }

    #[test]
    fn supports_indent_options() {
        let req = |indent| JsonRequest { mode: Mode::Beautify, indent, sort_keys: false, unescape: false, query: String::new(), input: r#"{"a":[1]}"#.into() };
        assert_eq!(run(&req(Indent::Four)).unwrap(), "{\n    \"a\": [\n        1\n    ]\n}");
        assert_eq!(run(&req(Indent::Tab)).unwrap(), "{\n\t\"a\": [\n\t\t1\n\t]\n}");
    }

    #[test]
    fn minifies_pretty_input() {
        assert_eq!(minify("{\n  \"a\" : [ 1 , 2 ],\r\n\t\"b\": \"x y\"\n}"), r#"{"a":[1,2],"b":"x y"}"#);
    }

    fn sorted(s: &str) -> String {
        run(&JsonRequest { mode: Mode::Minify, indent: Indent::Two, sort_keys: true, unescape: false, query: String::new(), input: s.into() }).unwrap()
    }

    #[test]
    fn sorts_keys_recursively_but_not_arrays() {
        assert_eq!(
            sorted(r#"{"b":1,"a":{"d":[{"z":0,"y":0},3,1],"c":2}}"#),
            r#"{"a":{"c":2,"d":[{"y":0,"z":0},3,1]},"b":1}"#
        );
    }

    #[test]
    fn sorts_by_decoded_code_point_and_keeps_duplicates_stable() {
        // "\u0041" is "A", which sorts before "a"; duplicates "k" keep their order.
        assert_eq!(sorted(r#"{"a":1,"\u0041":2,"k":"first","B":3,"k":"second"}"#), r#"{"\u0041":2,"B":3,"a":1,"k":"first","k":"second"}"#);
    }

    #[test]
    fn sorting_is_lossless_for_values() {
        assert_eq!(sorted(r#"{"b":12345678901234567890,"a":"x\"y"}"#), r#"{"a":"x\"y","b":12345678901234567890}"#);
    }

    const DOC: &str = r#"{"id":12345678901234567890,"items":[{"sku":"A-1","price":19.990},{"sku":"B-2","price":5}],"a.b":{"x":1},"t\u00ean":"Ann"}"#;

    fn query(q: &str, mode: Mode) -> Result<String, JsonError> {
        run(&JsonRequest { mode, indent: Indent::Two, sort_keys: false, unescape: false, query: q.into(), input: DOC.into() })
    }

    #[test]
    fn queries_a_path_keeping_values_exact() {
        assert_eq!(query("id", Mode::Minify).unwrap(), "12345678901234567890");
        assert_eq!(query("$.items[0].sku", Mode::Minify).unwrap(), r#""A-1""#);
        assert_eq!(query("items[-1]", Mode::Minify).unwrap(), r#"{"sku":"B-2","price":5}"#);
        assert_eq!(query("$.items[*].price", Mode::Beautify).unwrap(), "[\n  19.990,\n  5\n]");
        assert_eq!(query(r#"["a.b"].x"#, Mode::Minify).unwrap(), "1");
        assert_eq!(query("tên", Mode::Minify).unwrap(), r#""Ann""#);
        assert_eq!(query("items.*.sku", Mode::Minify).unwrap(), r#"["A-1","B-2"]"#);
        assert_eq!(query("  ", Mode::Minify).unwrap(), DOC);
    }

    #[test]
    fn says_when_a_query_finds_nothing_or_doesnt_read() {
        assert_eq!(query("items[9]", Mode::Minify).unwrap_err().to_string(), "nothing matches items[9]");
        assert_eq!(query("id.x", Mode::Minify).unwrap_err().to_string(), "nothing matches id.x");
        assert_eq!(query("items[abc]", Mode::Minify).unwrap_err().to_string(), "invalid query: [abc] is not an index, * or a quoted name");
        assert_eq!(query("items[0", Mode::Minify).unwrap_err().to_string(), "invalid query: a [ is never closed");
        assert_eq!(query("items..sku", Mode::Minify).unwrap_err().line, 0);
    }

    #[test]
    fn escapes_the_minified_json_as_a_string() {
        let escaped = run(&JsonRequest { mode: Mode::Escape, indent: Indent::Two, sort_keys: false, unescape: false, query: String::new(), input: "{\n \"a\": \"q\\\"\" }".into() }).unwrap();
        assert_eq!(escaped, r#""{\"a\":\"q\\\"\"}""#);
        // It reads back to the minified JSON.
        assert_eq!(serde_json::from_str::<String>(&escaped).unwrap(), r#"{"a":"q\""}"#);
        assert_eq!(query("items[0].sku", Mode::Escape).unwrap(), r#""\"A-1\"""#);
    }

    #[test]
    fn ignores_a_byte_order_mark() {
        assert_eq!(beautify("\u{feff}{\"a\":1}"), "{\n  \"a\": 1\n}");
    }

    #[test]
    fn unescapes_strings_only_when_asked() {
        let input = r#"{"t\u00eat":"Xin ch\u00e0o \ud83d\udc4b","q":"say \"hi\"\n\u0007","lone":"\ud800","n":1.50}"#;
        let req = |unescape| JsonRequest { mode: Mode::Minify, indent: Indent::Two, sort_keys: false, unescape, query: String::new(), input: input.into() };
        assert_eq!(run(&req(false)).unwrap(), input);
        // Characters for reading; what JSON must escape stays escaped; numbers and an unreadable string untouched.
        assert_eq!(run(&req(true)).unwrap(), r#"{"têt":"Xin chào 👋","q":"say \"hi\"\n\u0007","lone":"\ud800","n":1.50}"#);
        // Still JSON that reads back to the same strings.
        let readable = run(&JsonRequest { unescape: true, input: r#"["ch\u00e0o \"q\"\t\u001f"]"#.into(), ..req(true) }).unwrap();
        assert_eq!(serde_json::from_str::<Vec<String>>(&readable).unwrap(), vec!["chào \"q\"\t\u{1f}"]);
    }

    #[test]
    fn formats_top_level_scalars() {
        assert_eq!(beautify(" 42 "), "42");
        assert_eq!(beautify("\"hi\""), "\"hi\"");
    }

    #[test]
    fn reports_error_position() {
        let err = validate("{\n  \"a\": 1,\n}").unwrap_err();
        assert_eq!((err.line, err.column), (3, 1));
        assert!(!err.reason.is_empty() && !err.reason.contains(" at line "), "{}", err.reason);
        assert_eq!(err.to_string(), format!("line 3, column 1: {}", err.reason));
    }

    #[test]
    fn rejects_deep_nesting_instead_of_overflowing_the_stack() {
        let deep = format!("{}{}", "[".repeat(50_000), "]".repeat(50_000));
        let err = validate(&deep).unwrap_err();
        assert_eq!((err.line, err.column), (1, MAX_DEPTH + 1));
        assert!(err.reason.contains("nested"), "{}", err.reason);

        let objects = format!("{}1{}", r#"{"a":"#.repeat(MAX_DEPTH + 1), "}".repeat(MAX_DEPTH + 1));
        assert!(validate(&objects).is_err());
    }

    #[test]
    fn accepts_the_maximum_depth_and_ignores_brackets_in_strings() {
        let max = format!("{}{}", "[".repeat(MAX_DEPTH), "]".repeat(MAX_DEPTH));
        assert_eq!(minify(&max), max);
        let in_string = format!(r#"["{}\"{}"]"#, "[".repeat(500), "{".repeat(500));
        assert!(validate(&in_string).is_ok());
    }

    #[test]
    fn rejects_trailing_content_and_empty_input() {
        assert!(validate("{} x").is_err());
        assert!(validate("").is_err());
    }

    #[test]
    fn error_serializes_with_position() {
        let json = serde_json::to_value(validate("[1,]").unwrap_err()).unwrap();
        assert_eq!(json["code"], "invalidJson");
        assert_eq!(json["line"], 1);
        assert_eq!(json["column"], 4);
    }

    /// Timing only, not a correctness check. Run with:
    /// `cargo test --release --lib json_format_timings -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn json_format_timings() {
        use std::time::Instant;

        fn sample(target_bytes: usize) -> String {
            let item = |i: usize| {
                format!(
                    r#"{{"id":"RLFC{}-G-{:03}","component":"unit","building_number":{},"postal_code":14713,"street":{{"en":"Abdul Aziz Bin Askar","ar":"عبدالعزيز بن عسكر"}},"city":{{"en":"RIYADH","ar":"الرياض"}},"address_update_id":null,"unit_type":{},"geo":{{"lat":24.5{},"lng":46.6{}}}}}"#,
                    3870 + i, i % 1000, 3870 + i, i % 3, i, i
                )
            };
            let mut items = Vec::new();
            let mut len = 0;
            while len < target_bytes {
                let it = item(items.len());
                len += it.len() + 1;
                items.push(it);
            }
            format!(r#"{{"data":{{"total_item":{},"items":[{}]}}}}"#, items.len(), items.join(","))
        }

        fn median_ms(f: impl Fn()) -> f64 {
            let mut times: Vec<f64> = (0..3)
                .map(|_| {
                    let start = Instant::now();
                    f();
                    start.elapsed().as_secs_f64() * 1000.0
                })
                .collect();
            times.sort_by(|a, b| a.total_cmp(b));
            times[1]
        }

        println!("size    validate   beautify   sort keys  minify   (ms, median of 3)");
        for mb in [1usize, 10, 50] {
            let input = sample(mb * 1024 * 1024);
            let req = |mode, sort_keys| JsonRequest { mode, indent: Indent::Two, sort_keys, unescape: false, query: String::new(), input: input.clone() };
            let (beautify, sorted, minify) = (req(Mode::Beautify, false), req(Mode::Beautify, true), req(Mode::Minify, false));
            println!(
                "{mb:>3} MB  {:>8.1}  {:>9.1}  {:>9.1}  {:>7.1}",
                median_ms(|| validate(&input).unwrap()),
                median_ms(|| drop(run(&beautify).unwrap())),
                median_ms(|| drop(run(&sorted).unwrap())),
                median_ms(|| drop(run(&minify).unwrap())),
            );
        }
    }
}
