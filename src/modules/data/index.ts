import { FileJson } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const dataModule: ToolModule = {
  id: "data",
  ...META,
  group: "format",
  icon: FileJson,
  keywords: ["yaml", "yml", "csv", "tsv", "json", "convert", "typescript", "interface", "types"],
  view: lazyView(() => import("./DataView")),
};
