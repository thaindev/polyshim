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
  ],
};

const PARTS: Record<Part, ShortcutSection> = {
  editor: {
    title: "Code editor",
    items: [
      { keys: ["⌘F"], action: "Find, and replace where the text can be edited" },
      { keys: ["⌘G", "⇧⌘G"], action: "Next / previous match" },
    ],
  },
  tree: {
    title: "JSON tree view",
    items: [{ keys: ["⌘C"], action: "Copy the row's path" }],
  },
};

/** By tool id: the shared parts on its screen, and its own shortcuts. Tools with neither are left out. */
export const TOOL_SHORTCUTS: Record<string, { uses?: Part[]; items?: Shortcut[] }> = {
  notes: {
    uses: ["editor"],
    items: [
      { keys: ["⌘N"], action: "New note" },
      { keys: ["⇧⌘V"], action: "Keep what's on the clipboard as a note" },
      { keys: ["⌘P"], action: "Open a note: find it by its title or text" },
      { keys: ["⌘F"], action: "Search notes (inside a note: find in that note)" },
      { keys: ["↑", "↓", "↵"], action: "From search: go through the notes, then write in one" },
      { keys: ["⌫", "⌘Z"], action: "In the list: delete the note, then undo it" },
      { keys: ["⌥⌘B"], action: "Hide the notes list, or show it" },
      { keys: ["⇧⌘P"], action: "Format, minify or sort JSON: a Code note's, or what is selected in a Text note" },
      { keys: ["⌘B", "⌘I", "⌘E"], action: "Markdown note: bold / italic / code; type # - [] ``` to format a line" },
      { keys: ["⌘-click"], action: "Markdown note: open a link in your browser" },
      { keys: ["⇥", "⇧⇥"], action: "Indent / outdent (esc then ⇥ leaves the note)" },
      { keys: ["⌘+", "⌘−", "⌘0"], action: "Larger / smaller text, or back to the usual size" },
    ],
  },
  json: {
    uses: ["editor", "tree"],
    items: [{ keys: ["⌘↵"], action: "Format a large input now (smaller ones format as you type)" }],
  },
  curl: {
    uses: ["editor"],
    items: [{ keys: ["⌘Z", "⇧⌘Z"], action: "Undo / redo changes to the request (outside a text field)" }],
  },
  // A JSON result shows in an editor or a tree.
  codec: { uses: ["editor", "tree"] },
  encryption: { uses: ["editor", "tree"] },
  data: { uses: ["editor"] },
  openapi: { uses: ["editor"] },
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
