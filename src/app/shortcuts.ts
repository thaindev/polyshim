// Every keyboard shortcut, as shown in the Keyboard shortcuts list (⌘/). The list
// shows what works on the screen open now: that tool's own shortcuts, the shared
// ones it uses (code editor, JSON tree), then the few that work everywhere. Other
// tools' shortcuts are folded away. Add a line here when adding a shortcut.

import { MODULES } from "../modules/registry";

export interface Shortcut {
  /** Each is one key combination; more than one means "any of these". */
  keys: string[];
  action: string;
}

export interface ShortcutSection {
  title: string;
  items: Shortcut[];
  /** The open tool's own shortcuts. */
  current?: boolean;
}

/** Parts several tools share, each with its own shortcuts. */
type Part = "editor" | "tree";

/** App-wide, leaving out the standard macOS ones (⌘W, ⌘H, ⌘M …). */
const EVERYWHERE: ShortcutSection = {
  title: "Everywhere",
  items: [
    { keys: ["⌘K"], action: "Search tools: ↵ opens the first match, ↓ goes into the list" },
    { keys: ["⌘/"], action: "Show this list" },
    { keys: ["⌘Q"], action: "Quit (what is still unsaved is saved first)" },
    { keys: ["←", "→"], action: "On the bar between two panes: make one wider" },
  ],
};

const PARTS: Record<Part, ShortcutSection> = {
  editor: {
    title: "Code editor",
    items: [
      { keys: ["⌘F"], action: "Find, and replace where the text can be edited" },
      { keys: ["⌘G", "⇧⌘G"], action: "Next / previous match (↵ / ⇧↵ in the find box)" },
      { keys: ["⌘D"], action: "Also select the next occurrence of the selection" },
      { keys: ["⌥⌘[", "⌥⌘]"], action: "Fold / unfold the block at the cursor" },
    ],
  },
  tree: {
    title: "JSON tree view",
    items: [
      { keys: ["↑", "↓"], action: "Move between rows" },
      { keys: ["→", "←"], action: "Expand / collapse, or go to the first child / the parent" },
      { keys: ["↵"], action: "Expand or collapse (also Space)" },
      { keys: ["home", "end"], action: "First / last row" },
      { keys: ["⌘C"], action: "Copy the row's path" },
    ],
  },
};

/** By tool id: the shared parts on its screen, and its own shortcuts. Tools with neither are left out. */
export const TOOL_SHORTCUTS: Record<string, { uses?: Part[]; items?: Shortcut[] }> = {
  scratch: {
    uses: ["editor"],
    items: [
      { keys: ["⌘N"], action: "New note" },
      { keys: ["⇧⌘V"], action: "Keep what's on the clipboard as a note" },
      { keys: ["⌘F"], action: "Search notes (inside a note: find in that note)" },
      { keys: ["↑", "↓"], action: "From search and in the list: go through the notes" },
      { keys: ["↵"], action: "Write in the open note" },
      { keys: ["⌫"], action: "In the list: delete the note" },
      { keys: ["⌘Z"], action: "Undo a delete (outside the text)" },
      { keys: ["⇧⌘C"], action: "Copy the note" },
    ],
  },
  json: {
    uses: ["editor", "tree"],
    items: [{ keys: ["⌘↵"], action: "Format a large input now (smaller ones format as you type)" }],
  },
  curl: {
    uses: ["editor"],
    items: [
      { keys: ["⌘Z", "⇧⌘Z"], action: "Undo / redo changes to the request (outside a text field)" },
      { keys: ["⇧⌘C"], action: "Copy the generated code" },
      { keys: ["←", "→"], action: "Between the request tabs (Headers, Body …)" },
    ],
  },
  // A JSON result shows in an editor or a tree.
  codec: { uses: ["editor", "tree"] },
  encryption: { uses: ["editor", "tree"] },
  data: { uses: ["editor"] },
  jwt: { uses: ["editor"] },
};

const titleOf = (toolId: string) => MODULES.find((m) => m.id === toolId)?.title ?? toolId;

/** What the list shows with `toolId` open: its sections, then the other tools' own shortcuts (folded). */
export function shortcutsFor(toolId: string): { sections: ShortcutSection[]; others: ShortcutSection[] } {
  const tool = TOOL_SHORTCUTS[toolId];
  const own = tool?.items ? [{ title: titleOf(toolId), items: tool.items, current: true }] : [];
  const others = Object.entries(TOOL_SHORTCUTS)
    .filter(([id, t]) => id !== toolId && t.items)
    .map(([id, t]) => ({ title: titleOf(id), items: t.items! }));
  return { sections: [...own, ...(tool?.uses ?? []).map((p) => PARTS[p]), EVERYWHERE], others };
}
