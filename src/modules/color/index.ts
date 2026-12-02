import { Palette } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const colorModule: ToolModule = {
  id: "color",
  ...META,
  group: "format",
  icon: Palette,
  keywords: ["color", "colour", "hex", "rgb", "hsl", "oklch", "contrast", "wcag", "picker"],
  view: lazyView(() => import("./ColorView")),
};
