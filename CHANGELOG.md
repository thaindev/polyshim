# Changelog

What changed in each release of Polyshim. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

The release workflow copies the section of the version being released into its GitHub Release, so write it before tagging.

## [Unreleased]

### Added

- The window opens where it was left, at the same size (or full screen, or zoomed).
- The sidebar collapses to icons (its button at the bottom); ⌘K then opens it over the tool to search.
- **Notes**: each note has a mode, picked in the bar under it: **Text** (plain), **Markdown** (written as a document) or **Code** (JS / TS, JSON, Shell or PowerShell: what Polyshim's tools read, colored, with the JSON commands). A new note is Text; pasted text gets the mode it looks like, once. Nothing changes a note's mode but you.
- **Notes**: a Markdown note is a document you write in, like a Jira description: a toolbar on top (text style, bold, italic, strikethrough, code, lists, tasks, code block, quote) and their keys; typing `# `, `- `, `[] `, ``` ``` ``` or `**bold**` formats as you go, and Markdown pasted in comes in formatted. A code block has a language menu (and is colored by it), a Copy button, and Tab / ⇧Tab to indent; its languages are those of Polyshim's tools, the web (HTML, CSS), deploying (Dockerfile, YAML, Diff), the backends (Python, C#, Go, Rust, SQL) and mobile apps (Java, Kotlin, Swift), with their short names (```ts, ```sh, ```py …); a task's box is ticked with a click. ⌘F finds and replaces in it, as in other notes. A note switched to Markdown that Markdown would write differently (`_x_` as `*x*`, HTML tags) says so before your first edit, with a way back. The note is still saved as Markdown, so copying it (or part of it: from inside a code block, just the code) or sending it to another tool gives Markdown; Text mode shows it as written.
- **Notes**: the notes' font (Auto: proportional for Markdown, fixed-width for Text and Code), size (⌘+ / ⌘− / ⌘0) and line spacing, from the Text settings button.
- **Notes**: format, minify or sort the JSON in the selection or the note (⇧⌘P or Commands), as the JSON tool does; one step for ⌘Z.
- **Notes**: notes edit like code: several cursors (⌥-click, ⇧⌥-drag for a column, ⌘D, ⇧⌘L), Tab indents, brackets and quotes close themselves, other occurrences of the selection are marked.
- **Notes**: line wrap on or off (Text settings; off scrolls long lines sideways), remembered for every note but Markdown ones, which always wrap.
- **Notes**: hide the notes list (⌥⌘B) to give the note the room; ⌘P opens a note found by its title or text.

### Changed

- Fewer shortcuts, and the list (⌘/) keeps only what you need to know. ⇧⌘C no longer copies in Notes and cURL: their Copy button does. Keys every editor has (moving lines, several cursors, folding, the tree's arrows) still work, but aren't listed.
- **Scratch** is now **Notes**, a place for notes rather than a tray for pasted text (the notes stay; its settings, saved under the old name, start over): notes are kept until you delete them. Deleting unpinned notes 7 days after their last edit is now a switch (the hourglass above the list), off by default. **New note** is the main button.
- **Notes**: notes are no longer colored by what their text looks like each time it changes: a note saved before keeps the mode it was shown in, then only changes when you pick another.
- **Notes**: the list is calmer: two lines a note (its name, then when it was edited and its next line), no icon but the pin, and Clear unpinned and deleting old notes in the ⋯ menu above it.
- **Notes**: a Markdown note's title and preview in the list read without their marks (`#`, `**`, `- [ ]`).

### Fixed

- **Notes**: a name emptied goes back to the note's first line once you leave it, instead of leaving the note untitled.
- Two texts sent to Notes before it opened both arrive; the first was lost. Nor is one lost that arrives just as the notes are read.
- **Notes**: a note just edited no longer shows as edited "in 27 seconds" in the list and Quick Open.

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
