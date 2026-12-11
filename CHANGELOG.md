# Changelog

What changed in each release of Polyshim. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

The release workflow copies the section of the version being released into its GitHub Release, so write it before tagging.

## [Unreleased]

## [0.5.0] - 2026-12-11

### Added

- **Notes**: a **Trash**. A deleted note goes there instead of being gone: open it from **Trash** (with its count) at the top of the list, to read a note, **Restore** it as it was (pinned, named, its mode) or **Delete forever**. Notes are deleted for good 7 days after going in, when Polyshim starts; **Empty Trash** (confirmed first) deletes them all now. A note set to expire (⏱) now goes to the Trash too, so it can still be brought back. Saving text from another tool that is in the Trash brings that note back rather than keeping it twice. Notes in the Trash stay out of the count, search and ⌘P.

### Changed

- **Notes**: the list reads more clearly, as Apple Notes' does: each note's title is bold and a little larger, its time as bright as the text, and only the preview grey.
- **Notes**: a note's title and preview in the list pass over lines with no letter or digit (`{`, `]`, `---`, a table's rule), so a JSON note no longer shows just `{`.
- **Encode / Decode**: URL's modes are named by what you encode: **Whole URL** (keeps `: / ? & =`), **One value** (encodes them too) and **Form value** (space as `+`). Beside the mode, a line says what it is for, with JavaScript's name for it (`encodeURI`, `encodeURIComponent`).

## [0.4.0] - 2026-12-09

### Added

- **URL Parser**: **Save to Notes** keeps a URL for later (tool input is gone when you quit): the one entered, beside its field, or the rebuilt one, in its card.
- **Notes**: a link in a Markdown note opens in your default browser: ⌘-click it (the pointer turns to a hand while ⌘ is held), or **Open** in its link bar. Only web and mail addresses open; a plain click still puts the cursor in the link, to edit it.
- **OpenAPI**: a new tool to read an OpenAPI 3 or Swagger 2 spec, pasted as JSON or YAML. Its endpoints are listed by tag, with a search; one opens to its parameters, request body and responses, each schema written as TypeScript to copy. **Open in cURL** turns the endpoint into a curl command (required parameters and the auth it asks for filled with placeholders, an example body) in the cURL tool, to make code of; **Example in JSON** sends an example value to the JSON tool. Specs are kept in Notes: **Save to Notes** on the spec, and a note holding one opens with **Open in OpenAPI**. Nothing is fetched or sent: references to other files aren't followed, and there is no "Try it out".
- **JSON**: characters that look like a line break, a space or nothing but that JSON doesn't take (U+2028 line separator, non-breaking and zero-width spaces …), as text copied from a web page or a chat can hold, are found for you: the editors show them as a red •, with their code in the tooltip; when one is where the JSON fails, the error says which it is; and **Fix & format** turns them into the line break or space they look like (inside strings they stay, as JSON allows).

### Changed

- The window opens maximized the first time Polyshim starts; after that, where and how big it was left.
- **Notes**: in a Markdown note, a table wider than the text spreads into the margins, up to the editor's width, so its columns wrap less; text keeps its reading width, and a narrow table stays in line with it.
- **Notes**: a Markdown note reads easier: it is a centered column about 80 characters wide, as in Jira or Notion; its text is a step larger than the size set for notes (15 px by default) and more spaced; headings stand out (sections over a rule); links are the only orange text; code, code blocks and table heads sit on a box; quotes are a callout on an orange bar. In the dark theme its text is a little softer than bold and headings.

### Fixed

- **Notes**: switching a long note to Markdown (a whole Swagger JSON, say) no longer freezes the app: it took seconds, minutes for a megabyte, and now about as long as showing it.
- **Notes**: lines pasted into a Markdown note are now a paragraph each, as Google Docs or Notion paste them, so Quote, Code block or a list put on one line takes that line only (before, it took every line pasted with it). Pasted lines lose their indent, which Markdown would read as code when the note is opened again.

## [0.3.0] - 2026-12-07

### Added

- Every tool's footer ends with **⌘/ Shortcuts**: the key to the list of shortcuts, which a click on it opens too.
- **Notes**: a Markdown note keeps tables and images: pasted in (as Markdown, e.g. from a review written elsewhere) or opened, they show as a table and a picture, and are saved as Markdown, as they came. The toolbar's **Table** button puts in a 3 × 3 table; inside one, it opens a menu to add or delete rows and columns, or delete the table; Tab goes cell to cell, and past the last cell adds a row. Images are shown from `https` addresses.
- **Notes**: a Markdown note shows as a document (**Preview**) or as written (**Raw**), switched in the bar under it and remembered for every Markdown note. Raw is edited as text, like a Text note.
- **Notes**: the button to hide the notes list (⌥⌘B) is now at the top of the list, not in the tool's header. With the list hidden, the note's head starts with the list's icon and how many notes there are: a click shows the list again.
- **Notes**: the hint above a note (why ⇧⌘P opened nothing, an empty clipboard) has an ✕ to close it.
- **Notes**: a Markdown note's toolbar has **Link** (the address for the selected text; inside a link, to change or remove it) and **Horizontal rule**.

### Fixed

- **Notes**: a Markdown note saved `&`, `<` and `>` as `&amp;`, `&lt;`, `&gt;` (a title "A & B" read "A &amp; B" in the list and in Text mode). They are now written as they are, but where Markdown would read them otherwise (`&lt;b>`, `&amp;lt;`). Notes saved before read right in the list, and are written right at their next edit.

### Changed

- **Notes**: deleting a note 7 days after its last edit is now set on each note (the ⏱ button above it; the list says how many days it has left), not for every unpinned note at once. If the old switch was on, the notes it covered keep going as before. The ⋯ menu above the list is gone, with **Clear unpinned** in it.
- **Notes**: copying from a Markdown note's Preview gives its text as it reads, without Markdown's marks (a table's cells split by tabs, so a spreadsheet takes them as cells). Copy it from Raw, or with the note's Copy button, for Markdown.

## [0.2.0] - 2026-12-07

### Added

- The window opens where it was left, at the same size (or full screen, or zoomed).
- The sidebar collapses to icons (its button at the bottom); ⌘K then opens it over the tool to search.
- **Notes**: each note has a mode, picked in the bar under it: **Text** (plain), **Markdown** (written as a document) or **Code** (JS / TS, JSON, Shell or PowerShell: what Polyshim's tools read, colored, with the JSON commands). A new note is Text; pasted text gets the mode it looks like, once. Nothing changes a note's mode but you.
- **Notes**: a Markdown note is a document you write in, like a Jira description: a toolbar on top (text style, bold, italic, strikethrough, code, lists, tasks, code block, quote), and formatting as you type (`# `, `- `, `[] `, three backticks, `**bold**`). Markdown pasted in comes in formatted; a task's box is ticked with a click; ⌘F finds and replaces. The note is still saved as Markdown, so copying it (or part of it) or sending it to another tool gives Markdown, and Text mode shows it as written. A note switched to Markdown that would be written differently (`_x_` as `*x*`, HTML tags) says so before your first edit, with a way back.
- **Notes**: a Markdown note's code blocks have a language menu (and are colored by it), a Copy button for the code, and Tab / ⇧Tab to indent. Their languages: Polyshim's tools' (JSON, JavaScript, TypeScript, Shell, PowerShell), the web's (HTML, CSS), deploying (Dockerfile, YAML, Diff), backends (Python, C#, Go, Rust, SQL) and mobile apps (Java, Kotlin, Swift), also by their short names (`ts`, `sh`, `py` …).
- **Notes**: the notes' font (Auto: proportional for Markdown, fixed-width for Text and Code), size (⌘+ / ⌘− / ⌘0) and line spacing, from the Text settings button.
- **Notes**: format, minify or sort the JSON in the selection or the note (⇧⌘P or Commands), as the JSON tool does; one step for ⌘Z.
- **Notes**: notes edit like code: several cursors (⌥-click, ⇧⌥-drag for a column, ⌘D, ⇧⌘L), Tab indents, brackets and quotes close themselves, other occurrences of the selection are marked.
- **Notes**: line wrap on or off (Text settings; off scrolls long lines sideways), remembered for every note but Markdown ones, which always wrap.
- **Notes**: hide the notes list (⌥⌘B) to give the note the room; ⌘P opens a note found by its title or text.

### Changed

- Fewer shortcuts, and the list (⌘/) keeps only what you need to know. ⇧⌘C no longer copies in Notes and cURL: their Copy button does. Keys every editor has (moving lines, several cursors, folding, the tree's arrows) still work, but aren't listed.
- **Scratch** is now **Notes**, a place for notes rather than a tray for pasted text: your notes stay, and are kept until you delete them. Deleting unpinned notes 7 days after their last edit is now a switch (in the ⋯ menu above the list), off by default. **New note** is the main button.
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
