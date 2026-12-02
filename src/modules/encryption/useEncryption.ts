import { useRef } from "react";
import { type RunState as AutoRunState, useAutoRun } from "../../shared/hooks/useAutoRun";
import { runEncryption } from "./api";
import { type EncryptionForm, buildRequest, canRun, kdfParamsError } from "./model/form";
import { WIRE_ENCODING } from "./model/output";
import type { CryptoRequest, CryptoResponse } from "./model/types";

export type RunState = AutoRunState<CryptoResponse, CryptoRequest>;
export { freshResult, isPending, lastResult } from "../../shared/hooks/useAutoRun";

/**
 * Re-runs the operation whenever the form settles; `request` tells whether `state` is current.
 * The output comes back in hex (see model/output.ts): changing only the output encoding keeps
 * the same request, so nothing runs again.
 */
export function useEncryption(form: EncryptionForm): { state: RunState; request: CryptoRequest | null } {
  const last = useRef<{ form: EncryptionForm; request: CryptoRequest | null } | null>(null);
  const wire = { ...form, outputEncoding: WIRE_ENCODING };
  if (!last.current || !sameFields(last.current.form, wire)) {
    last.current = { form: wire, request: canRun(wire) && !kdfParamsError(wire) ? buildRequest(wire) : null };
  }
  return { state: useAutoRun(last.current.request, runEncryption), request: last.current.request };
}

function sameFields(a: EncryptionForm, b: EncryptionForm): boolean {
  return (Object.keys(a) as (keyof EncryptionForm)[]).every((k) => Object.is(a[k], b[k]));
}
