import { GitCompare } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const diffModule: ToolModule = {
  id: "diff",
  ...META,
  group: "format",
  icon: GitCompare,
  keywords: ["diff", "compare", "difference", "text", "json", "changes", "merge"],
  view: lazyView(() => import("./DiffView")),
};
