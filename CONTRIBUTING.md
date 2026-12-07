# Contributing to Polyshim

Thanks for helping. Bug reports and ideas go in [Issues](https://github.com/thaindev/polyshim/issues); for a larger change, open an issue first so we can agree on it before you write the code.

## Building from source

Requires Rust (`rustup`), Node.js with pnpm, and the Xcode command line tools.

```bash
pnpm install
pnpm tauri dev          # run the app with hot reload
```

| Command | What it does |
| --- | --- |
| `pnpm tauri dev` | Run the app in dev mode. A debug build runs as `app.polyshim.dev`, so its notes and window state (`~/Library/Application Support/app.polyshim.dev`) are apart from the installed app's (`app.polyshim`) |
| `pnpm tauri build` | `.app` + `.dmg` for this Mac's chip → `src-tauri/target/release/bundle` |
| `pnpm build:mac` | Universal build (Apple Silicon + Intel) → `src-tauri/target/universal-apple-darwin/release/bundle`. First: `rustup target add x86_64-apple-darwin aarch64-apple-darwin` |
| `pnpm test` / `pnpm test:rust` | Frontend (Vitest) / Rust unit tests |
| `pnpm test:e2e` | UI tests in WebKit (Playwright), with Tauri mocked |
| `pnpm typecheck` | TypeScript check |
| `pnpm bench:rust` | Rust JSON timings (1 / 10 / 50 MB) |
| `pnpm measure:startup` / `pnpm measure:bench` | Startup phases / large-JSON benchmark in the real app. Replaces the release bundle; run `pnpm tauri build` afterwards |
| `pnpm tauri icon design/logo.svg` | Regenerate app icons from `design/logo.svg`; then delete `src-tauri/icons/android` and `ios` |

Before sending a pull request, run `pnpm typecheck`, `pnpm test` and `pnpm test:e2e`, plus `pnpm test:rust` and `cargo clippy` when you touch `src-tauri`.

## Releasing

`.github/workflows/release.yml` builds the universal DMG on GitHub and drafts a release with it, its SHA-256, install notes and the version's changes:

1. Set `version` in `src-tauri/tauri.conf.json` (e.g. `0.2.0`).
2. In `CHANGELOG.md`, turn `## [Unreleased]` into `## [0.2.0] - <date>` (keep an empty `## [Unreleased]` above it) and check its notes. Commit.
3. `git tag v0.2.0 && git push origin v0.2.0`. The workflow stops if the tag doesn't match the version or the changelog has no section for it.
4. On the Releases page, check the draft (download the DMG and open it), then publish it.

While working, add each user-facing change under `## [Unreleased]` in `CHANGELOG.md`.

## Project structure

```
src/
  app/        shell: sidebar, tool slots, window reveal, keyboard shortcuts list
  modules/    one folder per tool (+ registry.ts listing them)
  shared/     UI components, hooks, helpers used by every tool
  measure/    startup/benchmark marks (only in measurement builds)
src-tauri/src/
  modules/    one Rust module per tool, each with its #[tauri::command]
  common/     encoding, randomness
  quit.rs     waits for the frontend to save before quitting
e2e/          Playwright tests
```

All heavy work (crypto, JSON formatting, hashing) runs in Rust; the UI builds a request and shows the result.

## Adding a tool

1. **Rust** (if it needs any): `src-tauri/src/modules/<tool>/` with a `#[tauri::command]`; register it in `modules/mod.rs` and `generate_handler!` in `lib.rs`.
2. **UI:** `src/modules/<tool>/index.ts` exporting a `ToolModule` with `view: lazyView(() => import("./View"))`, then add it to `MODULES` in `src/modules/registry.ts`. Don't use `React.lazy`: Suspense delays the first render by ~300 ms.
3. Put logic in pure functions under `model/` with tests. Build the view from `shared/ui` (`ToolHeader`, `ToolBody`, `FieldGrid`, `IoPanes`, `OutputPane`, `StatusBar`) and `useAutoRun`. `modules/codec` is the simplest example.
4. Opened tools stay mounted while hidden (data kept in memory, cleared on quit). Pause background work when `useIsActiveTool()` is false.
5. List the tool's keyboard shortcuts, and the shared parts it uses (code editor, JSON tree), in `src/app/shortcuts.ts`.

## Conventions

- **One orange button per screen:** its main action (`Button variant="primary"`). Everything else is the default button.
- **Errors say what to do,** not only what failed ("Wrong passphrase, or this isn't CryptoJS data").
- **Layouts work in a narrow window** (760 px): check with an e2e screenshot, in both themes.
- **Nothing leaves the machine:** no network calls from tools.

## Notes

- **Minimum macOS 12.0:** the CSS uses `light-dark()`, which needs Safari/WebKit 17.5+.
- **Window starts hidden** and is shown once the theme is applied and the first tool rendered, to avoid flashing; Rust shows it after 3 s as a fallback.
- **Quitting** (⌘Q, the menu, closing the window) goes through `src-tauri/src/quit.rs`: the frontend saves what it holds first (`onBeforeQuit`).
- **Intel test on Apple Silicon:** `arch -x86_64 <app>/Contents/MacOS/Polyshim` runs under Rosetta, which on macOS 27 shows an "App Update Required" notice. Normal launches don't.
- **WebKit time zones:** macOS's WebKit lists some zones by their old name (`Asia/Saigon`); `modules/time` maps the current names to them.
- **JWT:** decodes signed tokens (JWS) and verifies HS\*, RS\*, PS\*, ES256/384 and EdDSA signatures against a secret, PEM / certificate, JWK or JWKS (picked by `kid`). A public key is refused for HS\* tokens (alg confusion).
- **Encryption formats:** *CryptoJS / OpenSSL* (AES-256-CBC, passphrase, `Salted__` header) and *Node.js AES-256-GCM* (raw key, `iv | ciphertext | tag`); *Custom* exposes every setting.
