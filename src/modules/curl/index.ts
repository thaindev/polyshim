import { Terminal } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const curlModule: ToolModule = {
  id: "curl",
  ...META,
  group: "encoding",
  icon: Terminal,
  keywords: ["curl", "http", "request", "api", "fetch", "axios", "python", "requests", "csharp", "httpclient", "go", "convert", "code", "headers"],
  view: lazyView(() => import("./CurlView")),
};
