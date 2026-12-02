import { useEffect, useRef, useState } from "react";
import { type ToolError, toToolError } from "../lib/toolError";
import { useDebouncedValue } from "./useDebouncedValue";

export const AUTO_RUN_DEBOUNCE_MS = 300;

export type RunState<R, Req = unknown> =
  | { status: "idle" }
  | { status: "running"; last: R | null }
  /** `request` is the one that produced `result` (input may have changed since). */
  | { status: "success"; result: R; request: Req; elapsedMs: number }
  | { status: "error"; error: ToolError };

/**
 * Runs `run(request)` whenever `request` settles for `delayMs`; `null` means
 * "not enough input" (idle). At most one run is in flight: requests that
 * settle meanwhile wait, and only the latest of them runs next. The backend
 * cannot cancel work (e.g. a 128 MB scrypt), so this keeps slow runs from
 * piling up. Responses from superseded requests are dropped.
 * `request` must be referentially stable between changes (e.g. `useMemo`).
 */
export function useAutoRun<Req, Res>(
  request: Req | null,
  run: (request: Req) => Promise<Res>,
  delayMs = AUTO_RUN_DEBOUNCE_MS,
): RunState<Res, Req> {
  const pending = useDebouncedValue(request, delayMs);
  const [state, setState] = useState<RunState<Res, Req>>({ status: "idle" });
  const runRef = useRef(run);
  runRef.current = run;
  /** The request whose result should be shown; anything else is stale. */
  const latest = useRef<Req | null>(null);
  const busy = useRef(false);
  /** Settled while busy; only the newest is kept. */
  const queued = useRef<{ request: Req } | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    latest.current = pending;
    if (pending === null) {
      queued.current = null;
      setState({ status: "idle" });
      return;
    }
    setState((s) => ({ status: "running", last: s.status === "success" ? s.result : s.status === "running" ? s.last : null }));
    if (busy.current) {
      queued.current = { request: pending };
      return;
    }

    const start = (req: Req) => {
      busy.current = true;
      const started = performance.now();
      const settle = (next: RunState<Res, Req>) => {
        busy.current = false;
        if (!mounted.current) return;
        const waiting = queued.current;
        queued.current = null;
        if (waiting) start(waiting.request);
        else if (req === latest.current) setState(next);
      };
      runRef.current(req).then(
        (result) => settle({ status: "success", result, request: req, elapsedMs: performance.now() - started }),
        (error) => settle({ status: "error", error: toToolError(error) }),
      );
    };
    start(pending);
  }, [pending]);

  return state;
}

/**
 * Latest successful result, kept while a new run is in flight. It may belong to
 * an older request: fine for display (no flicker while typing), wrong for
 * actions that reuse the output; use `freshResult` for those.
 */
export function lastResult<R>(state: RunState<R, unknown>): R | null {
  if (state.status === "success") return state.result;
  if (state.status === "running") return state.last;
  return null;
}

/** Result of exactly `request`; null while it is still debouncing or running, after an error, or when idle. */
export function freshResult<R, Req>(state: RunState<R, Req>, request: Req | null): R | null {
  return request !== null && state.status === "success" && state.request === request ? state.result : null;
}

/** True while `request` has no result yet (debouncing or running); anything shown meanwhile is stale. */
export function isPending<R, Req>(state: RunState<R, Req>, request: Req | null): boolean {
  if (request === null || state.status === "error") return false;
  return !(state.status === "success" && state.request === request);
}
