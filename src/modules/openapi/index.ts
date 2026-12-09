import { FileCode } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const openApiModule: ToolModule = {
  id: "openapi",
  ...META,
  group: "format",
  icon: FileCode,
  keywords: ["swagger", "openapi", "api", "spec", "endpoint", "rest", "schema", "yaml", "typescript", "curl"],
  view: lazyView(() => import("./OpenApiView")),
};
