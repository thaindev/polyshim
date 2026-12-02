import { Binary } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const numberModule: ToolModule = {
  id: "number",
  ...META,
  group: "encoding",
  icon: Binary,
  keywords: ["number", "base", "hex", "binary", "octal", "decimal", "radix", "bits", "two's complement", "bytes", "size", "kb", "mb"],
  view: lazyView(() => import("./NumberView")),
};
