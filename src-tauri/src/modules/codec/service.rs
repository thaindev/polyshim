//! Text encoders/decoders. Text is always UTF-8; decoders are lenient about
//! whitespace and common separators so pasted values work.

use std::fmt::Write as _;

use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD, URL_SAFE, URL_SAFE_NO_PAD};
use base64::Engine;
use data_encoding::{BASE32, BASE32_NOPAD};
use percent_encoding::{percent_decode_str, utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};

use crate::common::encoding::{self, Encoding, EncodingError};

use super::error::{CodecError, Result};
use super::types::{BinaryInfo, CodecRequest, CodecResponse, Direction, FormatSpec, HexSeparator, HtmlMode, UrlMode};

/// Characters JS `encodeURIComponent` leaves as-is.
const URI_COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

/// Characters JS `encodeURI` leaves as-is (component set + URL structure).
const URI_FULL: &AsciiSet = &URI_COMPONENT
    .remove(b';')
    .remove(b',')
    .remove(b'/')
    .remove(b'?')
    .remove(b':')
    .remove(b'@')
    .remove(b'&')
    .remove(b'=')
    .remove(b'+')
    .remove(b'$')
    .remove(b'#');

/// Decoded bytes past this are left out of the hex dump (it would be megabytes of text).
const DUMP_BYTES: usize = 64 * 1024;
/// Images up to this size come back as Base64 for a preview.
const PREVIEW_BYTES: usize = 8 * 1024 * 1024;

/// What decoding gives: text, or bytes that aren't text (shown as a hex dump).
#[derive(Debug, PartialEq, Eq)]
pub enum Decoded {
    Text(String),
    Binary { dump: String, info: BinaryInfo },
}

pub fn run(req: &CodecRequest) -> Result<CodecResponse> {
    Ok(match req.direction {
        Direction::Encode => CodecResponse { output: encode(req.format, &req.input), binary: None },
        Direction::Decode => match decode(req.format, &req.input)? {
            Decoded::Text(output) => CodecResponse { output, binary: None },
            Decoded::Binary { dump, info } => CodecResponse { output: dump, binary: Some(info) },
        },
    })
}

pub fn encode(format: FormatSpec, text: &str) -> String {
    let bytes = text.as_bytes();
    match format {
        FormatSpec::Base64 { url_safe, padding } => match (url_safe, padding) {
            (false, true) => STANDARD.encode(bytes),
            (false, false) => STANDARD_NO_PAD.encode(bytes),
            (true, true) => URL_SAFE.encode(bytes),
            (true, false) => URL_SAFE_NO_PAD.encode(bytes),
        },
        FormatSpec::Hex { uppercase, separator } => {
            let sep = match separator {
                HexSeparator::None => "",
                HexSeparator::Space => " ",
            };
            bytes
                .iter()
                .map(|b| if uppercase { format!("{b:02X}") } else { format!("{b:02x}") })
                .collect::<Vec<_>>()
                .join(sep)
        }
        FormatSpec::Url { mode } => match mode {
            UrlMode::Component => utf8_percent_encode(text, URI_COMPONENT).to_string(),
            UrlMode::Full => utf8_percent_encode(text, URI_FULL).to_string(),
            UrlMode::Form => form_urlencoded::byte_serialize(bytes).collect(),
        },
        FormatSpec::Html { mode } => html_encode(text, mode),
        FormatSpec::JsonString => {
            let quoted = serde_json::to_string(text).expect("a string always serializes");
            quoted[1..quoted.len() - 1].to_string()
        }
        FormatSpec::Base32 { padding } => {
            if padding {
                BASE32.encode(bytes)
            } else {
                BASE32_NOPAD.encode(bytes)
            }
        }
        FormatSpec::Binary => bytes.iter().map(|b| format!("{b:08b}")).collect::<Vec<_>>().join(" "),
    }
}

pub fn decode(format: FormatSpec, text: &str) -> Result<Decoded> {
    let (bytes, mime) = decode_bytes(format, text)?;
    Ok(match String::from_utf8(bytes) {
        Ok(text) => Decoded::Text(text),
        Err(e) => binary(e.into_bytes(), mime),
    })
}

/// The decoded bytes, and the media type a data: URI gave.
fn decode_bytes(format: FormatSpec, text: &str) -> Result<(Vec<u8>, Option<String>)> {
    let plain = |bytes: Vec<u8>| Ok((bytes, None));
    match format {
        // Accepts both standard and URL-safe alphabets, with or without padding, and data: URIs.
        FormatSpec::Base64 { .. } => {
            let (text, mime) = split_data_uri(text)?;
            let normalized: String = text
                .chars()
                .filter(|c| !c.is_whitespace())
                .map(|c| match c {
                    '-' => '+',
                    '_' => '/',
                    c => c,
                })
                .collect();
            Ok((encoding::decode(&normalized, Encoding::Base64).map_err(from_encoding("base64"))?, mime))
        }
        // Accepts "0x" prefix and space/colon/dash/comma separators.
        FormatSpec::Hex { .. } => {
            let trimmed = text.trim();
            let body = trimmed
                .strip_prefix("0x")
                .or_else(|| trimmed.strip_prefix("0X"))
                .unwrap_or(trimmed);
            let cleaned: String =
                body.chars().filter(|c| !c.is_whitespace() && !matches!(c, ':' | '-' | ',')).collect();
            plain(encoding::decode(&cleaned, Encoding::Hex).map_err(from_encoding("hex"))?)
        }
        FormatSpec::Url { mode } => {
            let source = if mode == UrlMode::Form { text.replace('+', " ") } else { text.to_string() };
            plain(percent_decode_str(&source).collect())
        }
        FormatSpec::Html { .. } => plain(html_escape::decode_html_entities(text).into_owned().into_bytes()),
        // Accepts the content with or without surrounding quotes.
        FormatSpec::JsonString => {
            let trimmed = text.trim();
            let quoted = if trimmed.len() >= 2 && trimmed.starts_with('"') && trimmed.ends_with('"') {
                trimmed.to_string()
            } else {
                format!("\"{text}\"")
            };
            plain(serde_json::from_str::<String>(&quoted).map_err(|e| CodecError::invalid("JSON string", e))?.into_bytes())
        }
        FormatSpec::Base32 { .. } => {
            let cleaned: String = text
                .chars()
                .filter(|c| !c.is_whitespace() && *c != '=')
                .map(|c| c.to_ascii_uppercase())
                .collect();
            plain(BASE32_NOPAD.decode(cleaned.as_bytes()).map_err(|e| CodecError::invalid("base32", e))?)
        }
        FormatSpec::Binary => {
            let bits: String = text.chars().filter(|c| !c.is_whitespace()).collect();
            if let Some(c) = bits.chars().find(|c| !matches!(c, '0' | '1')) {
                return Err(CodecError::invalid("binary", format!("unexpected character {c:?}")));
            }
            if !bits.len().is_multiple_of(8) {
                return Err(CodecError::invalid("binary", format!("{} bits is not a multiple of 8", bits.len())));
            }
            let bytes = bits
                .as_bytes()
                .chunks(8)
                .map(|chunk| u8::from_str_radix(std::str::from_utf8(chunk).expect("ASCII digits"), 2).expect("validated bits"))
                .collect();
            plain(bytes)
        }
    }
}

/// `data:image/png;base64,iVBOR…` → the Base64 after the comma, and the media type.
fn split_data_uri(text: &str) -> Result<(&str, Option<String>)> {
    let t = text.trim_start();
    if t.len() < 5 || !t[..5].eq_ignore_ascii_case("data:") {
        return Ok((text, None));
    }
    let comma = t.find(',').ok_or_else(|| CodecError::invalid("base64", "a data: URI has a comma before its data"))?;
    let header = &t[5..comma];
    if !header.to_ascii_lowercase().ends_with(";base64") {
        return Err(CodecError::invalid("base64", "this data: URI isn't Base64 (no ;base64 before the comma)"));
    }
    let mime = header.split(';').next().filter(|m| !m.is_empty()).map(str::to_owned);
    Ok((&t[comma + 1..], mime))
}

/// Bytes that aren't text: their hex dump, size, and what they are when their signature says.
fn binary(bytes: Vec<u8>, mime_hint: Option<String>) -> Decoded {
    let sniffed = sniff(&bytes);
    let mime = sniffed.map(|(m, _)| m.to_owned()).or(mime_hint);
    let image = mime.as_deref().is_some_and(|m| m.starts_with("image/"));
    let info = BinaryInfo {
        size: bytes.len(),
        kind: sniffed.map(|(_, k)| k.to_owned()),
        base64: (image && bytes.len() <= PREVIEW_BYTES).then(|| STANDARD.encode(&bytes)),
        truncated: bytes.len() > DUMP_BYTES,
        mime,
    };
    Decoded::Binary { dump: hex_dump(&bytes[..bytes.len().min(DUMP_BYTES)]), info }
}

/// Media type and name from the first bytes (file signatures).
fn sniff(b: &[u8]) -> Option<(&'static str, &'static str)> {
    let at = |offset: usize, sig: &[u8]| b.len() >= offset + sig.len() && &b[offset..offset + sig.len()] == sig;
    Some(match () {
        _ if at(0, b"\x89PNG\r\n\x1a\n") => ("image/png", "PNG image"),
        _ if at(0, b"\xff\xd8\xff") => ("image/jpeg", "JPEG image"),
        _ if at(0, b"GIF87a") || at(0, b"GIF89a") => ("image/gif", "GIF image"),
        _ if at(0, b"RIFF") && at(8, b"WEBP") => ("image/webp", "WebP image"),
        _ if at(0, b"BM") && b.len() > 14 => ("image/bmp", "BMP image"),
        _ if at(0, b"\x00\x00\x01\x00") => ("image/x-icon", "ICO image"),
        _ if at(4, b"ftypavif") => ("image/avif", "AVIF image"),
        _ if at(0, b"%PDF-") => ("application/pdf", "PDF document"),
        _ if at(0, b"PK\x03\x04") => ("application/zip", "ZIP archive (or .docx, .xlsx, .jar …)"),
        _ if at(0, b"\x1f\x8b") => ("application/gzip", "gzip-compressed data"),
        _ if at(0, b"7z\xbc\xaf\x27\x1c") => ("application/x-7z-compressed", "7-Zip archive"),
        _ if at(0, b"\x00asm") => ("application/wasm", "WebAssembly module"),
        _ if at(0, b"\x7fELF") => ("application/x-elf", "ELF executable"),
        _ if at(0, b"\xca\xfe\xba\xbe") => ("application/java-vm", "Java class file"),
        _ if at(4, b"ftyp") => ("video/mp4", "MP4 / QuickTime media"),
        _ if at(0, b"ID3") => ("audio/mpeg", "MP3 audio"),
        _ if at(0, b"OggS") => ("audio/ogg", "Ogg media"),
        _ if at(0, b"\x28\xb5\x2f\xfd") => ("application/zstd", "Zstandard-compressed data"),
        _ => return None,
    })
}

/// Classic hex dump: offset, 16 bytes in two groups of 8, and their printable ASCII.
fn hex_dump(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 4 + bytes.len() / 16 * 12);
    for (row, chunk) in bytes.chunks(16).enumerate() {
        let _ = write!(out, "{:08x}  ", row * 16);
        for i in 0..16 {
            match chunk.get(i) {
                Some(b) => {
                    let _ = write!(out, "{b:02x} ");
                }
                None => out.push_str("   "),
            }
            if i == 7 {
                out.push(' ');
            }
        }
        out.push_str(" |");
        out.extend(chunk.iter().map(|&b| if b.is_ascii_graphic() || b == b' ' { b as char } else { '.' }));
        out.push_str("|\n");
    }
    out
}

fn html_encode(text: &str, mode: HtmlMode) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            c if mode == HtmlMode::NonAscii && !c.is_ascii() => {
                let _ = write!(out, "&#x{:X};", c as u32);
            }
            c => out.push(c),
        }
    }
    out
}

fn from_encoding(format: &'static str) -> impl Fn(EncodingError) -> CodecError {
    move |e| match e {
        EncodingError::InvalidInput { reason, .. } => CodecError::InvalidInput { format, reason },
        other => CodecError::invalid(format, other),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Decodes to text, failing the test on an error or binary result.
    fn dec(format: FormatSpec, text: &str) -> String {
        match decode(format, text).unwrap() {
            Decoded::Text(t) => t,
            other => panic!("expected text, got {other:?}"),
        }
    }

    const B64: FormatSpec = FormatSpec::Base64 { url_safe: false, padding: true };
    const HEX: FormatSpec = FormatSpec::Hex { uppercase: false, separator: HexSeparator::None };
    const B32: FormatSpec = FormatSpec::Base32 { padding: true };

    fn all_formats() -> Vec<FormatSpec> {
        let mut v = vec![FormatSpec::JsonString, FormatSpec::Binary];
        for url_safe in [false, true] {
            for padding in [false, true] {
                v.push(FormatSpec::Base64 { url_safe, padding });
            }
        }
        for uppercase in [false, true] {
            for separator in [HexSeparator::None, HexSeparator::Space] {
                v.push(FormatSpec::Hex { uppercase, separator });
            }
        }
        for mode in [UrlMode::Component, UrlMode::Form, UrlMode::Full] {
            v.push(FormatSpec::Url { mode });
        }
        for mode in [HtmlMode::Special, HtmlMode::NonAscii] {
            v.push(FormatSpec::Html { mode });
        }
        v.push(FormatSpec::Base32 { padding: true });
        v.push(FormatSpec::Base32 { padding: false });
        v
    }

    #[test]
    fn every_format_round_trips() {
        let text = "Xin chào 👋 <a href=\"x?y=1&z=2\">'q'</a>\n\ttab + slash/ 100%";
        for format in all_formats() {
            let encoded = encode(format, text);
            assert_eq!(dec(format, &encoded), text, "{format:?} -> {encoded}");
        }
    }

    #[test]
    fn base64_matches_rfc4648() {
        for (text, padded, unpadded) in [("", "", ""), ("f", "Zg==", "Zg"), ("fo", "Zm8=", "Zm8"), ("foobar", "Zm9vYmFy", "Zm9vYmFy")] {
            assert_eq!(encode(B64, text), padded);
            assert_eq!(encode(FormatSpec::Base64 { url_safe: false, padding: false }, text), unpadded);
        }
    }

    #[test]
    fn base64_url_safe_alphabet() {
        let url = FormatSpec::Base64 { url_safe: true, padding: false };
        assert_eq!(encode(B64, "??>"), "Pz8+");
        assert_eq!(encode(url, "??>"), "Pz8-");
        assert_eq!(encode(url, "???"), "Pz8_");
    }

    #[test]
    fn base64_decode_is_lenient() {
        assert_eq!(dec(B64, "Zm9v\nYmFy"), "foobar");
        assert_eq!(dec(B64, "Zm8"), "fo");
        assert_eq!(dec(B64, "Pz8-Pz8_"), "??>???"); // URL-safe input in standard mode
        assert!(matches!(decode(B64, "@@@"), Err(CodecError::InvalidInput { format: "base64", .. })));
    }

    #[test]
    fn hex_options_and_lenient_decode() {
        assert_eq!(encode(HEX, "Hi!"), "486921");
        assert_eq!(encode(FormatSpec::Hex { uppercase: true, separator: HexSeparator::Space }, "Hi!"), "48 69 21");
        for input in ["486921", "0x486921", "48:69:21", "48-69-21", "48 69, 21", "48 69 21\n"] {
            assert_eq!(dec(HEX, input), "Hi!", "{input}");
        }
        assert!(decode(HEX, "486").is_err());
    }

    #[test]
    fn url_modes_match_js() {
        let text = "a b&c=d/é";
        assert_eq!(encode(FormatSpec::Url { mode: UrlMode::Component }, text), "a%20b%26c%3Dd%2F%C3%A9");
        assert_eq!(encode(FormatSpec::Url { mode: UrlMode::Form }, text), "a+b%26c%3Dd%2F%C3%A9");
        assert_eq!(encode(FormatSpec::Url { mode: UrlMode::Full }, text), "a%20b&c=d/%C3%A9");
        assert_eq!(encode(FormatSpec::Url { mode: UrlMode::Component }, "-_.!~*'()"), "-_.!~*'()");
    }

    #[test]
    fn url_decode_handles_plus_only_in_form_mode() {
        assert_eq!(dec(FormatSpec::Url { mode: UrlMode::Form }, "a+b%2B"), "a b+");
        assert_eq!(dec(FormatSpec::Url { mode: UrlMode::Component }, "a+b%2B"), "a+b+");
    }

    #[test]
    fn html_encode_modes() {
        let special = FormatSpec::Html { mode: HtmlMode::Special };
        assert_eq!(
            encode(special, "<a href=\"x\">Tom & 'Jerry' café</a>"),
            "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39; café&lt;/a&gt;"
        );
        assert_eq!(encode(FormatSpec::Html { mode: HtmlMode::NonAscii }, "café"), "caf&#xE9;");
    }

    #[test]
    fn html_decode_named_and_numeric_entities() {
        let html = FormatSpec::Html { mode: HtmlMode::Special };
        assert_eq!(dec(html, "&lt;p&gt;caf&eacute; &#233; &#xE9; &nbsp;"), "<p>café é é \u{a0}");
    }

    #[test]
    fn json_string_escape() {
        assert_eq!(encode(FormatSpec::JsonString, "a\n\"q\"\tü\\"), "a\\n\\\"q\\\"\\tü\\\\");
        assert_eq!(dec(FormatSpec::JsonString, "\\u00e9\\n"), "é\n");
        assert_eq!(dec(FormatSpec::JsonString, " \"a\\\"b\" "), "a\"b");
        assert!(matches!(
            decode(FormatSpec::JsonString, "\\x41"),
            Err(CodecError::InvalidInput { format: "JSON string", .. })
        ));
    }

    #[test]
    fn base32_matches_rfc4648() {
        assert_eq!(encode(B32, "foobar"), "MZXW6YTBOI======");
        assert_eq!(encode(FormatSpec::Base32 { padding: false }, "foobar"), "MZXW6YTBOI");
        assert_eq!(dec(B32, "mzxw6ytboi"), "foobar");
        assert!(decode(B32, "189").is_err());
    }

    #[test]
    fn binary_groups_of_eight() {
        assert_eq!(encode(FormatSpec::Binary, "Hi"), "01001000 01101001");
        assert_eq!(dec(FormatSpec::Binary, "0100100001101001"), "Hi");
        assert!(matches!(decode(FormatSpec::Binary, "0102"), Err(CodecError::InvalidInput { .. })));
        assert!(matches!(decode(FormatSpec::Binary, "0100100"), Err(CodecError::InvalidInput { .. })));
    }

    #[test]
    fn binary_bytes_come_back_as_a_hex_dump_and_what_they_are() {
        // A 1×1 PNG.
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
        match decode(B64, png).unwrap() {
            Decoded::Binary { dump, info } => {
                assert_eq!(info.size, 70);
                assert_eq!(info.mime.as_deref(), Some("image/png"));
                assert_eq!(info.kind.as_deref(), Some("PNG image"));
                assert_eq!(info.base64.as_deref(), Some(png));
                assert!(!info.truncated);
                assert!(dump.starts_with("00000000  89 50 4e 47 0d 0a 1a 0a  00 00 00 0d 49 48 44 52  |.PNG........IHDR|\n"), "{dump}");
            }
            other => panic!("{other:?}"),
        }
        // Unknown bytes: a dump, no preview; a long one only starts the dump.
        match decode(HEX, &"ff".repeat(70_000)).unwrap() {
            Decoded::Binary { dump, info } => {
                assert_eq!((info.size, info.mime, info.kind, info.base64, info.truncated), (70_000, None, None, None, true));
                assert_eq!(dump.lines().count(), 64 * 1024 / 16);
                assert!(dump.ends_with("|................|\n"));
            }
            other => panic!("{other:?}"),
        }
        let short = match decode(B64, "/w==").unwrap() {
            Decoded::Binary { dump, .. } => dump,
            other => panic!("{other:?}"),
        };
        assert_eq!(short, format!("00000000  ff{}  |.|\n", " ".repeat(46)));
    }

    #[test]
    fn reads_base64_data_uris() {
        assert_eq!(dec(B64, "data:text/plain;base64,aGk="), "hi");
        assert_eq!(dec(B64, "  DATA:;charset=utf-8;BASE64,aGk="), "hi");
        // The data: URI's type names bytes that have no signature.
        match decode(B64, "data:application/x-thing;base64,/w==").unwrap() {
            Decoded::Binary { info, .. } => assert_eq!((info.mime.as_deref(), info.kind), (Some("application/x-thing"), None)),
            other => panic!("{other:?}"),
        }
        assert!(matches!(decode(B64, "data:text/plain,hi%20there"), Err(CodecError::InvalidInput { format: "base64", .. })));
        assert!(matches!(decode(B64, "data:image/png;base64"), Err(CodecError::InvalidInput { .. })));
    }

    #[test]
    fn names_common_file_signatures() {
        for (bytes, kind) in [
            (b"%PDF-1.7\n".to_vec(), "PDF document"),
            (b"\x1f\x8b\x08\x00".to_vec(), "gzip-compressed data"),
            (b"PK\x03\x04\x14\x00".to_vec(), "ZIP archive (or .docx, .xlsx, .jar …)"),
            (b"\xff\xd8\xff\xe0\x00\x10JFIF".to_vec(), "JPEG image"),
            (b"GIF89a\x01\x00".to_vec(), "GIF image"),
        ] {
            assert_eq!(sniff(&bytes).map(|(_, k)| k), Some(kind));
        }
        assert_eq!(sniff(b"\x00\x01\x02"), None);
    }

    #[test]
    fn run_dispatches_on_direction() {
        let req = |direction, input: &str| CodecRequest { direction, format: B64, input: input.into() };
        assert_eq!(run(&req(Direction::Encode, "hi")).unwrap(), CodecResponse { output: "aGk=".into(), binary: None });
        assert_eq!(run(&req(Direction::Decode, "aGk=")).unwrap(), CodecResponse { output: "hi".into(), binary: None });
        let bin = run(&req(Direction::Decode, "/w==")).unwrap();
        assert_eq!(bin.binary.map(|b| b.size), Some(1));
        let json = serde_json::to_value(run(&req(Direction::Decode, "iVBORw0KGgo=")).unwrap()).unwrap();
        assert_eq!(json["binary"]["kind"], "PNG image");
        assert_eq!(json["binary"]["truncated"], false);
    }

    #[test]
    fn error_serializes_as_code_and_message() {
        let json = serde_json::to_value(CodecError::invalid("hex", "odd length")).unwrap();
        assert_eq!(json, serde_json::json!({ "code": "invalidInput", "message": "invalid hex: odd length" }));
    }
}
