# Changelog

What changed in each release of Polyshim. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

The release workflow copies the section of the version being released into its GitHub Release, so write it before tagging.

## [Unreleased]

## [0.1.0] - 2026-12-02

First release: fifteen offline developer tools in one macOS app.

### Added

- **Scratch**: keep pasted text for later; saved as you type, searchable, pin what should stay. Opens notes in the tool that reads them.
- **Encryption**: AES (GCM, CBC, CTR, ECB) and ChaCha20, with CryptoJS / OpenSSL and Node.js formats built in; spots CryptoJS data pasted in another format.
- **Hash**: MD5, SHA-1, SHA-2 and SHA-3 digests and HMACs of text or files of any size, with progress; checks a pasted checksum line.
- **JWT**: decode, verify (secret, PEM, JWK or JWKS) and re-sign tokens, with the token colored by part.
- **Encode / Decode**: Base64, URL, hex, HTML entities, JSON string, Base32 and binary, with the format detected.
- **Number Base**: decimal, hex, binary and octal; fixed-size integers and byte sizes.
- **URL Parser**: editable parts and decoded parameters; JWTs, timestamps and Base64 inside them decoded.
- **cURL**: read a curl, fetch or PowerShell request and get fetch, axios, Python, C#, Go or PowerShell code.
- **JSON**: beautify, minify and escape keeping every digit and key; paths, tree view, fixes for almost-JSON.
- **JSON ↔ YAML / CSV**: convert between formats or generate TypeScript types; suggests the format you pasted.
- **Text Diff**: line and word diff, unified or side by side.
- **Regex Tester**: live highlighting, named groups, replace preview, and where an unclosed bracket opens.
- **Time Converter**: Unix timestamps and dates in UTC, local time or any time zone.
- **Color**: HEX, RGB, HSL, OKLCH and ARGB; WCAG contrast with the nearest color that passes.
- **UUID / ULID**: generate v4, v7 and ULIDs; read the version and time inside one.
- Keyboard shortcuts for the screen you're on (<kbd>⌘/</kbd>); light and dark themes; anything unsaved is saved before quitting.
