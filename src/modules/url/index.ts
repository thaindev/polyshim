import { Link } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const urlModule: ToolModule = {
  id: "url",
  ...META,
  group: "encoding",
  icon: Link,
  keywords: ["url", "uri", "query", "parameters", "params", "parse", "redirect", "oauth", "fragment"],
  view: lazyView(() => import("./UrlView")),
};
