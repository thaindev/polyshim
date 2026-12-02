---
paths:
  - "src/modules/scratch/**"
  - "src-tauri/src/modules/notes/**"
---

# Scratch module

- Notes file: `notes.json` in the app data folder, written atomically by Rust (`src-tauri/src/modules/notes`).
- An unreadable file is renamed `notes-unreadable-<time>.json` and a new one started; if renaming fails, nothing is saved over it.
- Saves are debounced 300 ms and chained in order; "Saved" shows only when no write is pending. Saving before quitting: see the quit-and-save rule.
- The open note keeps its list position while edited and moves up once left.
- The editor remounts per note (`key`), so undo history never crosses notes; a note started by typing in the blank editor keeps its editor (and cursor).
