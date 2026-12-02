// Runs a regex in a worker with a time limit; falls back to the UI thread where
// workers are unavailable (tests).

import { type RegexRequest, type RegexResult, execute } from "./regex";

export const TIME_LIMIT_MS = 1000;

let worker: Worker | null = null;

function getWorker(): Worker {
  worker ??= new Worker(new URL("./regex.worker.ts", import.meta.url), { type: "module" });
  return worker;
}

export function runRegex(request: RegexRequest): Promise<RegexResult> {
  if (typeof Worker === "undefined") {
    try {
      return Promise.resolve(execute(request));
    } catch (e) {
      return Promise.reject({ code: "invalidPattern", message: (e as Error).message });
    }
  }
  return new Promise((resolve, reject) => {
    const w = getWorker();
    const timer = setTimeout(() => {
      // The only way to stop a running regex: kill the worker; the next run starts a fresh one.
      w.terminate();
      worker = null;
      reject({
        code: "timeout",
        message: `Stopped after ${TIME_LIMIT_MS / 1000} s: the pattern backtracks too much on this text (e.g. nested quantifiers like (a+)+).`,
      });
    }, TIME_LIMIT_MS);
    w.onmessage = (e: MessageEvent<{ ok: true; result: RegexResult } | { ok: false; message: string }>) => {
      clearTimeout(timer);
      if (e.data.ok) resolve(e.data.result);
      else reject({ code: "invalidPattern", message: e.data.message });
    };
    w.postMessage(request);
  });
}
