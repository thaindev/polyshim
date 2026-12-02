import { Fingerprint } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const uuidModule: ToolModule = {
  id: "uuid",
  ...META,
  group: "generators",
  icon: Fingerprint,
  keywords: ["uuid", "guid", "ulid", "v4", "v7", "random", "id", "generate"],
  view: lazyView(() => import("./UuidView")),
};
