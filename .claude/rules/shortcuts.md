---
paths:
  - "src/app/shortcuts.ts"
  - "src/modules/**/*.tsx"
  - "src/shared/ui/code/**"
  - "src/shared/ui/tree/**"
---

# Keyboard shortcuts

- Every shortcut is listed in `src/app/shortcuts.ts`, shown with ⌘/ (`src/app/ShortcutsDialog.tsx`). **Adding or changing a shortcut means updating that file.**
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
