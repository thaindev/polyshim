import { Hash } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const hashModule: ToolModule = {
  id: "hash",
  ...META,
  group: "crypto",
  icon: Hash,
  keywords: ["md5", "sha1", "sha256", "sha512", "sha3", "hmac", "digest", "checksum", "file"],
  view: lazyView(() => import("./HashView")),
};
