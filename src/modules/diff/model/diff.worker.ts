// Diffs off the UI thread: large, very different texts take seconds and would
// otherwise freeze the app after every pause in typing.

import { type DiffOptions, diffText } from "./diff";

self.onmessage = (e: MessageEvent<{ a: string; b: string; options: DiffOptions }>) => {
  try {
    self.postMessage({ ok: true, result: diffText(e.data.a, e.data.b, e.data.options) });
  } catch (err) {
    self.postMessage({ ok: false, message: err instanceof Error ? err.message : String(err) });
  }
};
