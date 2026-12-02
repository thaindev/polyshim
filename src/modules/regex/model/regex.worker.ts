// Runs regexes off the UI thread, so a catastrophically backtracking pattern
// can be stopped (by terminating this worker) instead of freezing the app.

import { type RegexRequest, execute } from "./regex";

self.onmessage = (e: MessageEvent<RegexRequest>) => {
  try {
    self.postMessage({ ok: true, result: execute(e.data) });
  } catch (err) {
    self.postMessage({ ok: false, message: err instanceof Error ? err.message : String(err) });
  }
};
