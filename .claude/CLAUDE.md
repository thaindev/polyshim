# Polyshim: notes for Claude

Setup, commands, structure, conventions and how to add a tool are in `CONTRIBUTING.md` (`README.md` is for users). Topic rules in `.claude/rules/` load by themselves when matching files are opened.

## Before calling a change done

- `pnpm typecheck`, `pnpm test`, `pnpm test:e2e`; plus `pnpm test:rust` and `cargo clippy` when touching `src-tauri`.
- UI changes: look at a screenshot from an e2e test (`page.screenshot` into `test-results/`), in both themes. The theme is forced by the toggle (`getByRole("radio", { name: "Light" })`), so `emulateMedia` alone isn't enough.
- Unit tests mock `CodeEditor` as a `<textarea>` (see `ScratchView.test.tsx`); real CodeMirror behaviour is covered in `CodeEditor.test.tsx` and e2e.

## Always

- Anything a tool keeps in memory and saves later must be saved before the app quits: read `.claude/rules/quit-and-save.md`, even when the saving doesn't go through an `api.ts`.
