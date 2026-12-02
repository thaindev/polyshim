import { Braces } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const jsonModule: ToolModule = {
  id: "json",
  ...META,
  group: "format",
  icon: Braces,
  keywords: ["beautify", "pretty", "prettify", "format", "minify", "validate", "lint"],
  view: lazyView(() => import("./JsonView")),
};
