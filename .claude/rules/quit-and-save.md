---
paths:
  - "src-tauri/src/quit.rs"
  - "src-tauri/src/lib.rs"
  - "src/shared/lib/beforeQuit.ts"
  - "src/modules/**/api.ts"
---

# Quitting and saving

- ⌘Q, the menu's Quit and closing the window go through `src-tauri/src/quit.rs`:
  1. Rust emits `app:before-quit`.
  2. The frontend runs the `onBeforeQuit` tasks (`src/shared/lib/beforeQuit.ts`), then calls `app_quit`.
  3. If the frontend doesn't answer within 2 s, the app quits anyway.
- macOS's own Quit item (`terminate:`) ends the app without an event that can be held back, so the app menu's Quit is replaced by one that goes through `quit.rs`.
- Anything kept in memory and saved later (debounced) must register with `onBeforeQuit`, like Scratch does.
- Not verifiable in tests (they run in a browser): check in `pnpm tauri dev` by typing and pressing ⌘Q at once.
