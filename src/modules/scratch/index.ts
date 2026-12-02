import { StickyNote } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const scratchModule: ToolModule = {
  id: "scratch",
  ...META,
  group: "workspace",
  icon: StickyNote,
  keywords: ["notes", "scratch", "paste", "clipboard", "temp", "save", "keep"],
  view: lazyView(() => import("./ScratchView")),
};
