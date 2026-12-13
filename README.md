<div align="center">

<img src="design/logo.svg" width="96" alt="Polyshim logo">

# Polyshim

**A shim for every format: the everyday developer utilities, in one small, fast macOS app.**<br>
Decode a JWT, beautify JSON, turn a curl into code, hash a file: offline, without pasting secrets into a website.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![macOS 12+](https://img.shields.io/badge/macOS-12%2B-black?logo=apple)](#install)
[![Built with Tauri 2](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)](https://tauri.app)
[![Latest release](https://img.shields.io/github/v/release/thaindev/polyshim)](https://github.com/thaindev/polyshim/releases/latest)

**[Website](https://thaindev.github.io/polyshim/)** · **[Download](https://github.com/thaindev/polyshim/releases/latest)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/screenshot-dark.png">
  <img src="docs/images/screenshot-light.png" alt="Polyshim: the JSON tool beautifying a pasted object" width="880">
</picture>

</div>

## Why Polyshim

A *shim* is the thin piece that makes two things fit. Polyshim is a set of them, for the data you paste every day.

- **Private.** Everything runs on your Mac. Nothing is sent anywhere: no account, no analytics, no network calls (the app's content security policy blocks them).
- **Fast.** A native Tauri app (Rust + the system WebKit), not a bundled browser. Heavy work (crypto, multi-MB JSON, large files) runs in Rust, off the UI thread.
- **Exact.** JSON keeps every digit, key order and duplicate key. Hashes stream files of any size. Times are shown in UTC, local time and any zone.
- **Keyboard-first.** <kbd>⌘K</kbd> finds a tool, <kbd>⌘/</kbd> lists the shortcuts of the screen you're on.
- **Connected.** Tools hand work to each other: a JWT found in a URL or a Base64 string opens in the JWT tool; any result can be kept in Notes.

## Tools

| Group | Tool | What it does |
| --- | --- | --- |
| **Workspace** | Notes | Your notes, in plain text, Markdown (shown as a document) or code: saved as you type, searchable, pinned ones on top; deleted notes stay 7 days in the Trash, to be restored |
| **Crypto** | Encryption | AES (GCM, CBC, CTR, ECB) and ChaCha20 encrypt / decrypt; CryptoJS / OpenSSL and Node.js formats built in; PBKDF2, scrypt, Argon2id |
| | Hash | MD5, SHA-1, SHA-2, SHA-3 digests and HMACs of text or files of any size; check a pasted checksum line |
| | JWT | Decode, verify (HS, RS, PS, ES, EdDSA with a secret, PEM, JWK or JWKS) and re-sign tokens |
| **Encoding** | Encode / Decode | Base64, URL, hex, HTML entities, JSON string, Base32, binary; detects the format, previews decoded images |
| | Number Base | Decimal, hex, binary, octal; fixed-size integers (two's complement) and byte sizes |
| | URL Parser | Split a URL into editable parts and decoded parameters; decodes JWTs, timestamps and Base64 inside them |
| | cURL | Read a curl, fetch or PowerShell request (as copied from DevTools), edit it, and get fetch, axios, Python, C#, Go or PowerShell code |
| **Format** | JSON | Beautify, minify, escape; query with paths; tree view; fixes almost-JSON (comments, single quotes, trailing commas) |
| | JSON ↔ YAML / CSV | Convert between JSON, YAML and CSV, or generate TypeScript types |
| | OpenAPI | Read an OpenAPI 3 or Swagger 2 spec (JSON or YAML): endpoints by tag, their parameters, bodies and responses as TypeScript; an endpoint as curl (to the cURL tool), an example to the JSON tool. Nothing is sent |
| | Text Diff | Line and word diff, unified or side by side; ignore whitespace or case; compare JSON with keys sorted |
| | Regex Tester | JavaScript regex with live highlighting, named groups, replace preview, and code to copy |
| | Time Converter | Unix timestamps (s, ms, µs, ns) and dates in UTC, local time or any time zone |
| | Color | HEX, RGB, HSL, OKLCH, Android ARGB; WCAG contrast, with the nearest color that passes |
| **Generators** | UUID / ULID | Generate UUID v4, v7 and ULIDs; read the version and creation time inside one |

## Install

**Requirements:** macOS 12 (Monterey) or later, Apple Silicon or Intel.

1. Download the latest `Polyshim_<version>_universal.dmg` from [Releases](https://github.com/thaindev/polyshim/releases/latest).
2. Open it and drag **Polyshim** to **Applications**.

> [!NOTE]
> Polyshim isn't signed with an Apple Developer ID yet, so the first launch shows **"Polyshim" Not Opened** (*Apple could not verify "Polyshim" is free of malware…*). Click **Done**, not *Move to Trash*, then open it once in either way:
>
> - **System Settings → Privacy & Security**, scroll to *"Polyshim" was blocked to protect your Mac*, click **Open Anyway** and confirm with your password or Touch ID.
> - Or in Terminal: `xattr -dr com.apple.quarantine /Applications/Polyshim.app`
>
> After that it opens like any other app. (On recent macOS, right-click → Open no longer skips this check.)

To build it yourself instead, see [Building from source](CONTRIBUTING.md#building-from-source).

## Keyboard shortcuts

Press <kbd>⌘/</kbd> in the app for the full list of the screen you're on. The ones that work everywhere:

| Shortcut | Action |
| --- | --- |
| <kbd>⌘K</kbd> | Search tools (<kbd>↵</kbd> opens the first match) |
| <kbd>⌘/</kbd> | Show keyboard shortcuts |
| <kbd>⌘F</kbd> | Find in a code editor (in Notes: search notes) |
| <kbd>⌘Q</kbd> | Quit (anything unsaved is saved first) |

## Privacy

Polyshim makes no network requests: no telemetry, no update checks, no crash reports. Tool input stays in memory and is gone when you quit. The only things written to disk are:

- **notes**: `~/Library/Application Support/app.polyshim/notes.json`
- **Preferences** (theme, last tool, pane sizes, chosen options): the app's local web storage

The cURL tool only *reads* commands; it never sends the request.

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/thaindev/polyshim/issues). For code, read [CONTRIBUTING.md](CONTRIBUTING.md): how to build, run the tests, and add a tool.

## Acknowledgements

Built on [Tauri](https://tauri.app), [React](https://react.dev), [CodeMirror](https://codemirror.net), the [RustCrypto](https://github.com/RustCrypto) crates, [jsonwebtoken](https://github.com/Keats/jsonwebtoken), [yaml](https://eemeli.org/yaml/), [jsdiff](https://github.com/kpdecker/jsdiff) and [Lucide](https://lucide.dev) icons. Inspired by [DevToys](https://github.com/DevToys-app/DevToys) and [IT Tools](https://github.com/CorentinTh/it-tools).

## License

[MIT](LICENSE)
