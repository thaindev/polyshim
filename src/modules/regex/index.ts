import { Regex } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const regexModule: ToolModule = {
  id: "regex",
  ...META,
  group: "format",
  icon: Regex,
  keywords: ["regex", "regexp", "regular expression", "match", "replace", "pattern", "test"],
  view: lazyView(() => import("./RegexView")),
};
