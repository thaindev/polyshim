import { LockKeyhole } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const encryptionModule: ToolModule = {
  id: "encryption",
  ...META,
  group: "crypto",
  icon: LockKeyhole,
  keywords: ["aes", "gcm", "cbc", "chacha", "decrypt", "cipher", "cryptojs", "openssl"],
  view: lazyView(() => import("./EncryptionView")),
};
