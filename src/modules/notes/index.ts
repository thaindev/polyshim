import { StickyNote } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const notesModule: ToolModule = {
  id: "notes",
  ...META,
  group: "workspace",
  icon: StickyNote,
  keywords: ["notes", "markdown", "paste", "clipboard", "save", "keep"],
  view: lazyView(() => import("./NotesView")),
};
