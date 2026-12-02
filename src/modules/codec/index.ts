import { ArrowRightLeft } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const codecModule: ToolModule = {
  id: "codec",
  ...META,
  group: "encoding",
  icon: ArrowRightLeft,
  keywords: ["base64", "url", "percent", "hex", "html", "entity", "escape", "json", "base32", "binary"],
  view: lazyView(() => import("./CodecView")),
};
