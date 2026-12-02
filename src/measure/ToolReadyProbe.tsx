import { useEffect } from "react";
import { afterPaint, mark } from "./marks";

let reported = false;

/** Rendered after the first tool view in measurement builds; reports once it has painted. */
export function ToolReadyProbe() {
  useEffect(() => {
    if (reported) return;
    reported = true;
    mark("toolCommitted");
    afterPaint(() => {
      mark("toolReady");
      void import("./report").then((m) => m.report());
    });
  }, []);
  return null;
}
