import { KeySquare } from "lucide-react";
import { type ToolModule, lazyView } from "../types";
import { META } from "./meta";

export const jwtModule: ToolModule = {
  id: "jwt",
  ...META,
  group: "crypto",
  icon: KeySquare,
  keywords: ["jwt", "token", "bearer", "jws", "verify", "signature", "jwk", "jwks", "claims"],
  view: lazyView(() => import("./JwtView")),
};
