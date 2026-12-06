// What the command palette (⇧⌘P) can do to a note's text: the JSON tool's formatting, on
// every selected range, or on the whole note when nothing is selected. They call the same
// Rust command as the JSON tool, so they give the same results.

import { formatJson, type JsonRequest } from "../../../shared/lib/json";

export interface NoteCommand {
  id: string;
  group: "JSON";
  title: string;
  /** The new text for `text`; rejects (with a message to show) when it can't. */
  run: (text: string) => Promise<string>;
}

const json = (mode: JsonRequest["mode"], sortKeys = false) => async (input: string) =>
  (await formatJson({ mode, indent: "two", sortKeys, input })).output;

export const COMMANDS: readonly NoteCommand[] = [
  { id: "json.format", group: "JSON", title: "Format", run: json("beautify") },
  { id: "json.minify", group: "JSON", title: "Minify", run: json("minify") },
  { id: "json.sortKeys", group: "JSON", title: "Format with keys sorted A→Z", run: json("beautify", true) },
  { id: "json.escape", group: "JSON", title: "Write as a string literal", run: json("escape") },
];

/** The commands whose group and title have every word of `query` (any case), in list order. */
export function findCommands(query: string, commands: readonly NoteCommand[] = COMMANDS): NoteCommand[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return commands.filter((c) => {
    const name = `${c.group} ${c.title}`.toLowerCase();
    return words.every((w) => name.includes(w));
  });
}
