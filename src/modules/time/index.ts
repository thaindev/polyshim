import { Clock } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const timeModule: ToolModule = {
  id: "time",
  ...META,
  group: "format",
  icon: Clock,
  keywords: ["timestamp", "unix", "epoch", "date", "time", "utc", "iso", "timezone", "rfc 2822"],
  view: lazyView(() => import("./TimeView")),
};
