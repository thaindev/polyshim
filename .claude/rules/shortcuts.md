---
paths:
  - "src/app/shortcuts.ts"
  - "src/modules/**/*.tsx"
  - "src/shared/ui/code/**"
  - "src/shared/ui/tree/**"
---

# Keyboard shortcuts

- The app's own shortcuts are listed in `src/app/shortcuts.ts`, shown with ⌘/ (`src/app/ShortcutsDialog.tsx`). **Adding or changing one means updating that file.**
- Every tool's `StatusBar` ends with "⌘/ Shortcuts" (opens the list, through the `ShowShortcuts` context App gives, in `shared/ui/showShortcuts.ts`). The user chose that one key only (2026-12): no other keys go in the footer.
- Kept short on purpose (the user asked for only what's needed): keys every editor or list has (CodeMirror's and TipTap's defaults: moving lines, several cursors, folding, headings and lists in Markdown; arrows in a tree, tabs or a split bar; ⌘Q) work but aren't listed. Markdown's formatting keys show in the toolbar's tooltips. Before adding a shortcut, ask whether a button already does it.
- `TOOL_SHORTCUTS[toolId]`:
  - `items`: the tool's own shortcuts.
  - `uses`: the shared parts on its screen: `"editor"` if it renders `CodeEditor`, `"tree"` if `JsonTree`; `OutputPane` renders both.
  - A new tool with an editor or tree needs a `uses` entry even without shortcuts of its own. Nothing checks this automatically.
- The list shows the open tool, the parts it uses, then "Everywhere"; other tools are folded. Keep "Everywhere" to app-specific keys (no standard macOS ⌘W, ⌘H …).

## Writing a shortcut

- Listen on `window` only while the tool is active (`useIsActiveTool`).
- Use `metaKey`, not `ctrlKey`: ⌃N, ⌃F move the cursor in macOS text fields.
- Skip `e.defaultPrevented`: CodeMirror's ⌘F inside an editor wins over a tool's ⌘F.
- Leave ⌘Z alone inside text fields (they undo their own typing).
- Show the key in the control's `title`, e.g. `title="New note (⌘N)"`.
